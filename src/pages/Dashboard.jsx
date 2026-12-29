import React, { useState } from "react";
import { useApp } from "../store/AppProvider.jsx";
import { useAccountData } from "../hooks/useAccountData.js";
import { useTransactionEditor } from "../hooks/useTransactionEditor.js";
import { fmtMoney } from "../utils/format.js";
import { buildOverview, dateKey } from "../utils/overview.js";
import {
  Button,
  DataTable,
  Notice,
  Panel,
  Resource,
} from "../components/ui.jsx";
import { DateInput } from "../components/DateInput.jsx";
import { Icon } from "../components/Icon.jsx";
import { CashflowChart, ExpenseDonut } from "../components/OverviewCharts.jsx";

export default function Dashboard() {
  const { account, accounts, session, go, selectAccount, refresh, canRoute } =
    useApp();
  const resource = useAccountData();
  const edit = useTransactionEditor(resource);
  const [days, setDays] = useState(30);
  const [end, setEnd] = useState(dateKey(new Date()));
  const {
    transactions = [],
    categories = [],
    categoryError,
  } = resource.data || {};
  const model = buildOverview(transactions, categories, end, days);
  const name = session.identity?.split("@")[0] || "teman";
  const period = `${new Date(model.from + "T12:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" })} – ${new Date(end + "T12:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}`;
  const retention = model.income > 0 ? (model.net / model.income) * 100 : null;
  const hasExpenseCorrections = model.categories.some((row) => row.amount < 0);
  const biggest = model.categories.find((row) => row.amount > 0);
  const metrics = [
    {
      label: "Saldo kantong",
      value: account.saldo,
      icon: "akun",
      note: account.name,
    },
    {
      label: "Total pemasukan",
      value: model.income,
      icon: "up",
      note: `${model.incomeCount} transaksi`,
    },
    {
      label: "Total pengeluaran",
      value: model.expense,
      icon: "expense",
      note: `${model.expenseCount} transaksi`,
    },
    {
      label: "Rata-rata pengeluaran",
      value: model.expense / days,
      icon: "report",
      note: `Per hari selama ${days} hari`,
    },
  ];
  return (
    <div className="fin-overview">
      <header className="fin-welcome">
        <div className="fin-welcome-copy">
          <h1>Halo, {name}!</h1>
          <p>{period}</p>
        </div>
        {canRoute("transaksi") && (
          <Button
            className="fin-record"
            permission="transaksi"
            access="initiate"
            variant="primary"
            disabled={!resource.data || resource.loading}
            onClick={() => edit()}
          >
            <Icon name="plus" size={18} /> Catat transaksi
          </Button>
        )}
        <div className="fin-date-control">
          <div
            className="fin-segments"
            role="group"
            aria-label="Rentang periode"
          >
            {[7, 30, 90].map((value) => (
              <Button
                key={value}
                aria-pressed={days === value}
                onClick={() => setDays(value)}
              >
                {value} Hari
              </Button>
            ))}
          </div>
          <DateInput
            aria-label="Tanggal akhir periode"
            value={end}
            onChange={(event) => {
              if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value))
                setEnd(event.target.value);
            }}
          />
          <Button
            className="fin-icon-button"
            aria-label="Perbarui dashboard"
            onClick={refresh}
          >
            <Icon name="refresh" size={18} />
          </Button>
        </div>
      </header>
      <Resource resource={resource}>
        {categoryError && (
          <Notice tone="warn">
            Kategori gagal dimuat. Nama kategori dari transaksi tetap
            ditampilkan.
          </Notice>
        )}
        <div className="fin-metrics">
          {metrics.map((metric) => (
            <section className="fin-metric" key={metric.label}>
              <div>
                <h2>
                  <Icon name={metric.icon} size={17} />
                  {metric.label}
                </h2>
                <div
                  className="fin-metric-value"
                  role="group"
                  aria-label={`${metric.label}: ${fmtMoney(metric.value)}`}
                  tabIndex={0}
                  title={fmtMoney(metric.value)}
                >
                  <strong className="money">{fmtMoney(metric.value)}</strong>
                </div>
                <small>{metric.note}</small>
              </div>
            </section>
          ))}
        </div>
        <div className="fin-overview-grid">
          <div className="fin-overview-main">
            <div className="fin-chart-grid">
              <Panel title="Ringkasan keuangan" className="fin-summary-panel">
                <div className="fin-panel-subtitle">
                  {model.count} transaksi dalam {days} hari
                </div>
                <CashflowChart rows={model.daily} />
                <details className="fin-chart-data">
                  <summary>Lihat data harian</summary>
                  <DataTable
                    rows={model.daily}
                    rowKey={(row) => row.date}
                    columns={[
                      { key: "date", label: "Tanggal" },
                      {
                        key: "income",
                        label: "Pemasukan",
                        numeric: true,
                        render: (row) => fmtMoney(row.income),
                      },
                      {
                        key: "expense",
                        label: "Pengeluaran",
                        numeric: true,
                        render: (row) => fmtMoney(row.expense),
                      },
                    ]}
                  />
                </details>
              </Panel>
              <Panel title="Pengeluaran per kategori">
                <div className="fin-panel-subtitle">
                  {account.name} · {days} hari
                </div>
                <ExpenseDonut
                  key={`${days}:${end}`}
                  rows={model.categories}
                  total={model.expense}
                />
              </Panel>
            </div>
            <div className="fin-bottom-grid">
              <Panel
                title="Transaksi terbaru"
                actions={
                  <Button
                    className="fin-text-button"
                    aria-label="Lihat semua transaksi"
                    onClick={() => go("transaksi")}
                  >
                    Lihat semua <Icon name="arrow" size={14} />
                  </Button>
                }
              >
                <DataTable
                  rows={model.recent}
                  columns={[
                    {
                      key: "transactionDate",
                      label: "Tanggal",
                      render: (row) =>
                        new Date(
                          String(row.transactionDate).slice(0, 10) +
                            "T12:00:00",
                        ).toLocaleDateString("id-ID", {
                          day: "numeric",
                          month: "short",
                        }),
                    },
                    {
                      key: "name",
                      label: "Transaksi",
                      render: (row) => (
                        <button
                          className="fin-transaction-name"
                          onClick={() => go("transaksi", { detailId: row.id })}
                        >
                          <span
                            className={`fin-mini-icon ${Number(row.jenis) === 1 ? "green" : "gold"}`}
                          >
                            <Icon
                              name={Number(row.jenis) === 1 ? "up" : "kategori"}
                              size={15}
                            />
                          </span>
                          <span>
                            <strong>{row.name || "Tanpa nama"}</strong>
                            <small>
                              {categories.find(
                                (category) =>
                                  Number(category.id) ===
                                  Number(row.category?.id),
                              )?.category_name ||
                                row.category?.category_name ||
                                "Tanpa kategori"}
                            </small>
                          </span>
                        </button>
                      ),
                    },
                    {
                      key: "nominal",
                      label: "Jumlah",
                      numeric: true,
                      render: (row) => (
                        <span
                          className={
                            Number(row.jenis) === 1 ? "positive money" : "money"
                          }
                        >
                          {Number(row.jenis) === 1 ? "+" : "−"}{" "}
                          {fmtMoney(row.nominal)}
                        </span>
                      ),
                    },
                  ]}
                />
              </Panel>
              <Panel
                title="Kesehatan arus kas"
                actions={<Icon name="shield" size={18} />}
              >
                <div className="fin-health">
                  <div className="fin-health-value">
                    <span
                      className={`fin-icon-circle ${model.net >= 0 ? "green" : "orange"}`}
                    >
                      <Icon name="report" size={24} />
                    </span>
                    <div>
                      <small>Selisih pemasukan dan pengeluaran</small>
                      <strong
                        className={`money ${model.net >= 0 ? "positive" : "negative"}`}
                      >
                        {fmtMoney(model.net)}
                      </strong>
                    </div>
                  </div>
                  {retention !== null ? (
                    <>
                      <div className="fin-health-caption">
                        <span>
                          {retention < 0
                            ? "Defisit terhadap pemasukan"
                            : "Pemasukan yang tersisa"}
                        </span>
                        <strong>
                          {Math.abs(retention).toLocaleString("id-ID", {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1,
                          })}
                          %
                        </strong>
                      </div>
                      {retention >= 0 && retention <= 100 && (
                        <progress
                          aria-label="Persentase pemasukan tersisa"
                          max="100"
                          value={retention}
                        />
                      )}
                      <p>
                        {model.net >= 0
                          ? "Pengeluaranmu masih dalam batas pemasukan."
                          : "Pengeluaranmu melebihi pemasukan periode ini."}
                      </p>
                    </>
                  ) : (
                    <p>
                      Catat pemasukan untuk melihat perbandingan arus kas
                      periode ini.
                    </p>
                  )}
                  <Button
                    className="fin-health-link"
                    onClick={() => go("report")}
                  >
                    Pelajari di laporan <Icon name="arrow" size={16} />
                  </Button>
                </div>
              </Panel>
            </div>
            <div className="fin-period-note">
              <Icon name="shield" size={14} />
              <span>
                Ringkasan {account.name} · {period} · {model.count} transaksi
              </span>
            </div>
          </div>
          <aside className="fin-right-rail" aria-label="Kantong dan insight">
            <Panel
              title="Kantong saya"
              actions={
                <Button
                  className="fin-text-button"
                  aria-label="Lihat semua kantong"
                  onClick={() => go("akun")}
                >
                  Lihat semua <Icon name="arrow" size={13} />
                </Button>
              }
            >
              <div className="fin-wallets">
                {(accounts.data || []).slice(0, 4).map((row, index) => (
                  <button
                    key={row.id}
                    className="fin-wallet"
                    aria-pressed={Number(row.id) === Number(account.id)}
                    onClick={() => selectAccount(row.id)}
                  >
                    <span
                      className={`fin-mini-icon ${["gold", "green", "orange", "blue"][index]}`}
                    >
                      <Icon name="akun" size={19} />
                    </span>
                    <span>
                      <strong>{row.name}</strong>
                      <small>{row.accountNumber || "Rekening keuangan"}</small>
                    </span>
                    <b className="money">{fmtMoney(row.saldo)}</b>
                  </button>
                ))}
              </div>
            </Panel>
            <Panel
              title="Insight untukmu"
              actions={<Icon name="insight" size={18} />}
            >
              <div className="fin-insights">
                <div className="fin-insight">
                  <div>
                    <strong>
                      {hasExpenseCorrections
                        ? "Koreksi pengeluaran"
                        : biggest
                          ? "Pengeluaran terbesar"
                          : "Pengeluaran periode ini"}
                    </strong>
                    <p>
                      {hasExpenseCorrections
                        ? `Periode ini memuat koreksi nominal. Pengeluaran bersih ${fmtMoney(model.expense)}. Lihat rincian kategori untuk nilai lengkap.`
                        : biggest
                          ? `${biggest.name} sebesar ${fmtMoney(biggest.amount)} mencakup ${model.expense > 0 ? ((biggest.amount / model.expense) * 100).toFixed(0) : 0}% dari pengeluaran periode ini.`
                          : "Belum ada pengeluaran yang tercatat. Pilih periode lain untuk membandingkan."}
                    </p>
                  </div>
                </div>
              </div>
            </Panel>
          </aside>
        </div>
      </Resource>
    </div>
  );
}
