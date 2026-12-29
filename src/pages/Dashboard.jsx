import React, { useState } from "react";
import { useApp } from "../store/AppProvider.jsx";
import { useAccountData } from "../hooks/useAccountData.js";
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
      tone: "gold",
      note: account.name,
    },
    {
      label: "Total pemasukan",
      value: model.income,
      icon: "up",
      tone: "green",
      note: `${model.incomeCount} transaksi pemasukan`,
    },
    {
      label: "Total pengeluaran",
      value: model.expense,
      icon: "expense",
      tone: "orange",
      note: `${model.expenseCount} transaksi pengeluaran`,
    },
    {
      label: "Rata-rata pengeluaran",
      value: model.expense / days,
      icon: "report",
      tone: "blue",
      note: `Per hari · ${days} hari terakhir`,
    },
  ];
  return (
    <div className="fin-overview">
      <header className="fin-welcome">
        <div className="fin-welcome-copy">
          <span className="fin-greeting-icon">
            <Icon name="sun" size={30} />
          </span>
          <div>
            <div className="fin-eyebrow">RUANG KEUANGANMU</div>
            <h1>Halo, {name}!</h1>
            <p>Yuk, lihat perjalanan keuanganmu hari ini.</p>
          </div>
        </div>
        <div className="fin-date-control">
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
        <div className="fin-overview-grid">
          <div className="fin-overview-main">
            <div className="fin-metrics">
              {metrics.map((metric) => (
                <section className="fin-metric" key={metric.label}>
                  <span className={`fin-icon-circle ${metric.tone}`}>
                    <Icon name={metric.icon} size={22} />
                  </span>
                  <div>
                    <h2>{metric.label}</h2>
                    <div
                      className="fin-metric-value"
                      role="group"
                      aria-label={`${metric.label}: ${fmtMoney(metric.value)}`}
                      tabIndex={0}
                      title={fmtMoney(metric.value)}
                    >
                      <strong className="money">
                        {fmtMoney(metric.value)}
                      </strong>
                    </div>
                    <small>{metric.note}</small>
                  </div>
                </section>
              ))}
            </div>
            <div className="fin-chart-grid">
              <Panel
                title="Ringkasan keuangan"
                className="fin-summary-panel"
                actions={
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
                }
              >
                <div className="fin-panel-subtitle">
                  {period} · {account.name}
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
                  Komposisi pengeluaran · {days} hari terakhir
                </div>
                <ExpenseDonut rows={model.categories} total={model.expense} />
              </Panel>
            </div>
            <div className="fin-bottom-grid">
              <Panel
                title="Transaksi terbaru"
                actions={
                  <Button
                    className="fin-text-button"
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
                      <small>Sisa pemasukan periode ini</small>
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
                        <span>Pemasukan yang tersisa</span>
                        <strong>{retention.toFixed(1)}%</strong>
                      </div>
                      <progress
                        aria-label="Persentase pemasukan tersisa"
                        max="100"
                        value={Math.max(0, Math.min(100, retention))}
                      />
                      <p>
                        {model.net >= 0
                          ? "Pemasukanmu masih lebih besar dari pengeluaran. Terus jaga kebiasaan baik ini."
                          : "Pengeluaran melebihi pemasukan periode ini. Tinjau kembali pengeluaranmu."}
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
                <Button className="fin-text-button" onClick={() => go("akun")}>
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
                <Button className="fin-add-wallet" onClick={() => go("akun")}>
                  <Icon name="plus" size={15} />
                  Kelola kantong
                </Button>
              </div>
            </Panel>
            <Panel
              title="Insight untukmu"
              actions={<Icon name="insight" size={18} />}
            >
              <div className="fin-insights">
                <div className="fin-insight gold">
                  <Icon name="insight" size={22} />
                  <div>
                    <strong>
                      {hasExpenseCorrections
                        ? "Koreksi pengeluaran"
                        : biggest
                          ? "Pengeluaran terbesar"
                          : "Mulai dari satu catatan"}
                    </strong>
                    <p>
                      {hasExpenseCorrections
                        ? `Periode ini memuat koreksi nominal. Pengeluaran bersih ${fmtMoney(model.expense)}; lihat rincian kategori untuk nilai lengkap.`
                        : biggest
                          ? `${biggest.name} menyumbang ${model.expense > 0 ? ((biggest.amount / model.expense) * 100).toFixed(0) : 0}% dari pengeluaran periode ini.`
                          : "Catat transaksi pertamamu untuk mengenali pola keuanganmu."}
                    </p>
                  </div>
                </div>
                <div className="fin-insight green">
                  <Icon name="shield" size={22} />
                  <div>
                    <strong>
                      {model.net >= 0
                        ? "Jaga keseimbanganmu"
                        : "Waktunya evaluasi"}
                    </strong>
                    <p>
                      {model.count
                        ? `Selisih pemasukan dan pengeluaranmu ${fmtMoney(model.net)}. Lihat laporan untuk detailnya.`
                        : "Insight akan mengikuti transaksi pada kantong dan periode yang kamu pilih."}
                    </p>
                  </div>
                </div>
              </div>
            </Panel>
            <Panel title="Menu cepat">
              <div className="fin-shortcuts">
                {[
                  { name: "transaksi", label: "Catat transaksi" },
                  { name: "akun", label: "Kelola kantong" },
                  { name: "kategori", label: "Atur kategori" },
                  { name: "report", label: "Laporan" },
                  { name: "dailyschedule", label: "Jadwal harian" },
                  { name: "pengaturan", label: "Pengaturan" },
                ]
                  .filter((item) => canRoute(item.name))
                  .map((item) => (
                    <Button key={item.name} onClick={() => go(item.name)}>
                      <Icon name={item.name} size={21} />
                      <span>{item.label}</span>
                    </Button>
                  ))}
              </div>
            </Panel>
            <div className="fin-rail-note">
              <span className="fin-note-mark">i.</span>
              <p>
                Lebih sadar hari ini.
                <br />
                <strong>Lebih siap esok hari.</strong>
              </p>
            </div>
          </aside>
        </div>
      </Resource>
    </div>
  );
}
