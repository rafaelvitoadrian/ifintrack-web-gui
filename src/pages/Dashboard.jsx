import React, { useState } from "react";
import { useApp } from "../store/AppProvider.jsx";
import { useOverview } from "../hooks/useAccountData.js";
import { useStorage } from "../hooks/useStorage.js";
import { useTransactionEditor } from "../hooks/useTransactionEditor.js";
import { fmtMoney } from "../utils/format.js";
import { dayText, monthText, rangeText, today } from "../utils/period.js";
import {
  Button,
  DataTable,
  Empty,
  Money,
  Notice,
  Panel,
  RefreshButton,
  Resource,
} from "../components/ui.jsx";
import { BudgetList } from "../components/BudgetList.jsx";
import { Icon } from "../components/Icon.jsx";
import { QuickEntryButton } from "../components/QuickEntry.jsx";
import {
  CategoryBars,
  LineChart,
  expenseSeries,
  incomeSeries,
} from "../components/Charts.jsx";

export default function Dashboard() {
  const { account, session, go, refresh, canRoute } = useApp();
  const date = today();
  const resource = useOverview(date);
  const edit = useTransactionEditor(resource);
  const { categoryError } = resource;
  const {
    model,
    recent = [],
    budgets = [],
    categories = [],
  } = resource.data || {};
  const name = session.identity?.split("@")[0] || "teman";
  return (
    <div className="fin-overview">
      <header className="fin-welcome">
        <div className="fin-welcome-copy">
          <h1>Halo, {name}!</h1>
          <p>
            {new Date(date + "T12:00:00").toLocaleDateString("id-ID", {
              dateStyle: "full",
            })}
          </p>
        </div>
        <RefreshButton label="Perbarui beranda" onClick={refresh} />
        <QuickEntryButton categories={categories} disabled={!resource.data} />
        {canRoute("transaksi") && (
          <Button
            icon="plus"
            permission="transaksi"
            access="initiate"
            variant="primary"
            disabled={!resource.data || resource.loading}
            onClick={() => edit()}
          >
            Catat transaksi
          </Button>
        )}
      </header>
      <div className="fin-overview-grid">
        <Wallets />
        <div className="fin-overview-main">
          <Resource resource={resource}>
            {categoryError && (
              <Notice tone="warn">
                Kategori gagal dimuat. Nama kategori dari transaksi tetap
                ditampilkan.
              </Notice>
            )}
            {model && (
              <>
                <MonthReport model={model} account={account} />
                <TopSpending model={model} />
                {budgets.length > 0 && <BudgetSummary rows={budgets} />}
                <Recent rows={recent} categories={categories} />
              </>
            )}
          </Resource>
        </div>
      </div>
    </div>
  );
}

/** Balance of every kantong together, and a shortcut to each of them. */
function Wallets() {
  const { account, accounts, go, selectAccount } = useApp();
  const [hidden, setHidden] = useStorage("fintrack.hideBalance", false);
  const rows = accounts.data || [];
  const money = (value) => (hidden ? "Rp ••••••" : fmtMoney(value));
  const total = rows.reduce((sum, row) => sum + Number(row.saldo || 0), 0);
  return (
    <section className="panel fin-balance" aria-label="Saldo dan kantong">
      <div className="fin-balance-total">
        <h2>Total saldo</h2>
        <Button
          icon={hidden ? "eye" : "eyeOff"}
          variant="quiet"
          aria-label={hidden ? "Tampilkan saldo" : "Sembunyikan saldo"}
          aria-pressed={hidden}
          onClick={() => setHidden(!hidden)}
        />
        <div
          className="fin-balance-value"
          role="group"
          aria-label={`Total saldo: ${hidden ? "disembunyikan" : money(total)}`}
          tabIndex={0}
        >
          <strong className="money">{money(total)}</strong>
        </div>
        <small>{rows.length} kantong</small>
      </div>
      <header className="panel-head">
        <h2>Kantong saya</h2>
        <Button
          variant="quiet"
          aria-label="Lihat semua kantong"
          onClick={() => go("akun")}
        >
          Lihat semua
        </Button>
      </header>
      <div className="fin-wallets">
        {rows.slice(0, 4).map((row) => (
          <button
            key={row.id}
            className="fin-wallet"
            aria-pressed={Number(row.id) === Number(account.id)}
            onClick={() => selectAccount(row.id)}
          >
            <span>
              <strong>{row.name}</strong>
              <small>{row.accountNumber || "Tanpa nomor"}</small>
            </span>
            <b className="money">{money(row.saldo)}</b>
          </button>
        ))}
      </div>
    </section>
  );
}

/** This month's running total against the average of the three months before. */
function MonthReport({ model, account }) {
  const { go } = useApp();
  const [kind, setKind] = useState("expense");
  const series = kind === "expense" ? expenseSeries : incomeSeries;
  const gap = model[kind] - model.average[kind];
  const until = `sampai tanggal ${+model.date.slice(8)}`;
  return (
    <Panel
      title="Laporan bulan ini"
      actions={
        <Button variant="quiet" onClick={() => go("report")}>
          Lihat laporan
        </Button>
      }
    >
      <p className="fin-panel-subtitle">
        {account.name} · {monthText(model.date)}
      </p>
      <div
        className="fin-month-totals"
        role="group"
        aria-label="Tren bulan ini"
      >
        {[expenseSeries, incomeSeries].map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={kind === item.key}
            onClick={() => setKind(item.key)}
          >
            <span>
              <i style={{ background: item.color }} />
              {item.label}
            </span>
            <strong className="money">{fmtMoney(model[item.key])}</strong>
          </button>
        ))}
        <div>
          <span>Selisih</span>
          <strong className="money">{fmtMoney(model.net)}</strong>
        </div>
      </div>
      {model.empty ? (
        <Empty>
          Tren muncul setelah ada transaksi bulan ini atau tiga bulan terakhir.
        </Empty>
      ) : (
        <>
          <p className="fin-month-gap">
            {model.average[kind] > 0
              ? gap === 0
                ? `Sama dengan rata-rata 3 bulan ${until}.`
                : `${fmtMoney(Math.abs(gap))} ${gap > 0 ? "di atas" : "di bawah"} rata-rata 3 bulan ${until}.`
              : `Belum ada ${series.label.toLowerCase()} pada tiga bulan sebelumnya untuk dibandingkan.`}
          </p>
          <LineChart
            label={`Tren ${series.label.toLowerCase()} bulan ini`}
            rows={model.trend.map((row) => ({
              ...row,
              label: String(+row.date.slice(8)),
              title: dayText(row.date),
            }))}
            series={[
              {
                key: `${kind}Average`,
                label: "Rata-rata 3 bulan sebelumnya",
                color: "var(--muted)",
                dashed: true,
              },
              { ...series, label: `${series.label} bulan ini` },
            ]}
          />
        </>
      )}
    </Panel>
  );
}

const spans = { week: "Minggu", month: "Bulan" };

/** Spending of the week or month against the same days before, and its categories. */
function TopSpending({ model }) {
  const { go } = useApp();
  const [unit, setUnit] = useState("month");
  const period = model[unit];
  const change = period.change;
  return (
    <Panel
      title="Pengeluaran teratas"
      actions={
        <div className="view-options" role="group" aria-label="Rentang waktu">
          {Object.entries(spans).map(([key, label]) => (
            <Button
              key={key}
              aria-pressed={unit === key}
              onClick={() => setUnit(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      }
    >
      <div className="fin-spending">
        <div className="fin-compare">
          <p>
            {change === null
              ? `Tidak ada pengeluaran pada hari yang sama ${spans[unit].toLowerCase()} lalu.`
              : Math.round(change) === 0
                ? `Sama dengan ${spans[unit].toLowerCase()} lalu.`
                : `${Math.abs(change).toFixed(0)}% lebih ${change > 0 ? "tinggi" : "rendah"} dari ${spans[unit].toLowerCase()} lalu.`}
          </p>
          <CategoryBars
            rows={[
              {
                name: `${spans[unit]} ini, ${rangeText(period.from, period.to)}`,
                amount: period.expense,
              },
              {
                name: `${spans[unit]} lalu, ${rangeText(period.previousFrom, period.previousTo)}`,
                amount: period.previous,
                tone: "past",
              },
            ]}
          />
        </div>
        <div className="fin-top">
          <CategoryBars
            rows={period.categories}
            limit={5}
            onSelect={(row) =>
              go("report", {
                section: "expense",
                unit,
                category: { id: row.id, name: row.name },
              })
            }
          />
          {period.categories.length > 0 && (
            <Button
              variant="quiet"
              onClick={() => go("report", { section: "expense", unit })}
            >
              Lihat rincian pengeluaran
            </Button>
          )}
        </div>
      </div>
    </Panel>
  );
}

/** The budgets that are closest to their limit, or past it. */
function BudgetSummary({ rows }) {
  const { go } = useApp();
  const used = (row) => row.spent / row.amount;
  return (
    <Panel
      title="Anggaran"
      actions={
        <Button
          variant="quiet"
          aria-label="Lihat semua anggaran"
          onClick={() => go("anggaran")}
        >
          Lihat semua
        </Button>
      }
    >
      <BudgetList
        showPeriod
        rows={[...rows].sort((a, b) => used(b) - used(a)).slice(0, 3)}
      />
    </Panel>
  );
}

const shortDate = (row) =>
  row.transactionDate ? dayText(String(row.transactionDate).slice(0, 10)) : "";

function Recent({ rows, categories }) {
  const { go } = useApp();
  const names = new Map(
    categories.map((row) => [Number(row.id), row.category_name]),
  );
  return (
    <Panel
      title="Transaksi terbaru"
      className="fin-recent"
      actions={
        <Button
          variant="quiet"
          aria-label="Lihat semua transaksi"
          onClick={() => go("transaksi")}
        >
          Lihat semua
        </Button>
      }
    >
      {!rows.length ? (
        <Empty>Transaksi yang Anda catat akan muncul di sini.</Empty>
      ) : (
        <DataTable
          rows={rows}
          columns={[
            {
              key: "name",
              label: "Transaksi",
              render: (row) => (
                <button
                  className="fin-transaction-name"
                  onClick={() => go("transaksi", { detailId: row.id })}
                >
                  <span
                    className={`fin-mini-icon ${row.transfer || Number(row.jenis) === 1 ? "green" : "gold"}`}
                  >
                    <Icon
                      name={
                        row.transfer
                          ? "integrasi"
                          : Number(row.jenis) === 1
                            ? "up"
                            : "expense"
                      }
                      size={15}
                    />
                  </span>
                  <span>
                    <strong>{row.name || "Tanpa nama"}</strong>
                    <small>
                      {(row.transfer && "Antar kantong") ||
                        names.get(Number(row.category?.id)) ||
                        row.category?.category_name ||
                        "Tanpa kategori"}
                      <span className="fin-recent-date">
                        {" · "}
                        {shortDate(row)}
                      </span>
                    </small>
                  </span>
                </button>
              ),
            },
            {
              key: "transactionDate",
              label: "Tanggal",
              render: shortDate,
            },
            {
              key: "nominal",
              label: "Jumlah",
              numeric: true,
              render: (row) => (
                <Money value={row.nominal} direction={Number(row.jenis)} />
              ),
            },
          ]}
        />
      )}
    </Panel>
  );
}
