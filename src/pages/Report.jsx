import React, { useState } from "react";
import { useApp } from "../store/AppProvider.jsx";
import { useAccountData } from "../hooks/useAccountData.js";
import {
  dateOnly,
  effectiveCategoryType,
  periodText,
  summarize,
} from "../utils/report.js";
import { fmtMoney, fmtDateTime } from "../utils/format.js";
import {
  Button,
  DataTable,
  Field,
  Money,
  Notice,
  PageHeader,
  Panel,
  Resource,
} from "../components/ui.jsx";
import { CategoryBars, Metrics, TrendChart } from "../components/Charts.jsx";
import { DateInput } from "../components/DateInput.jsx";
export default function Report() {
  const { account } = useApp();
  const resource = useAccountData();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [order, setOrder] = useState("newest");
  const {
    transactions = [],
    categories = [],
    categoryError,
  } = resource.data || {};
  const rows = transactions
    .filter((row) => {
      const day = dateOnly(row.transactionDate);
      return (
        (!from || (day && day >= from)) &&
        (!to || (day && day <= to)) &&
        [1, 2].includes(Number(row.jenis))
      );
    })
    .sort(
      (a, b) =>
        (order === "oldest" ? 1 : -1) *
          dateOnly(a.transactionDate).localeCompare(
            dateOnly(b.transactionDate),
          ) || Number(b.id) - Number(a.id),
    );
  const model = summarize(account, rows, categories, { from, to });
  const byId = new Map(categories.map((row) => [Number(row.id), row]));
  const categoryColumns = [
    { key: "name", label: "Kategori" },
    {
      key: "amount",
      label: "Total",
      numeric: true,
      render: (row) => fmtMoney(row.amount),
    },
    {
      key: "share",
      label: "Proporsi",
      numeric: true,
      render: (row) => `${row.share.toFixed(1)}%`,
    },
    { key: "count", label: "Transaksi", numeric: true },
  ];
  return (
    <>
      <PageHeader
        title="Report"
        subtitle={`${account.name} · ${account.accountNumber}`}
      >
        <Button onClick={resource.reload}>Muat ulang</Button>
      </PageHeader>
      <Panel title="Periode laporan">
        <div className="toolbar">
          <Field label="Dari tanggal">
            <DateInput
              label="Dari tanggal"
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </Field>
          <Field label="Sampai tanggal">
            <DateInput
              label="Sampai tanggal"
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </Field>
          <Field label="Urutan transaksi">
            <select
              value={order}
              onChange={(event) => setOrder(event.target.value)}
            >
              <option value="newest">Terbaru dahulu</option>
              <option value="oldest">Terlama dahulu</option>
            </select>
          </Field>
          <Button
            onClick={() => {
              setFrom("");
              setTo("");
            }}
          >
            Semua periode
          </Button>
        </div>
      </Panel>
      <Resource resource={resource}>
        {from && to && from > to ? (
          <div role="alert">
            <Notice tone="danger">
              Tanggal mulai harus sebelum atau sama dengan tanggal akhir.
            </Notice>
          </div>
        ) : (
          <>
            <p className="muted">{periodText(from, to, model)}</p>
            {categoryError && (
              <Notice tone="warn">
                Daftar kategori gagal dimuat. Kategori dari transaksi dan
                fallback jenis dipakai.
              </Notice>
            )}
            {model.categoryTypeMismatches > 0 && (
              <Notice tone="warn">
                {model.categoryTypeMismatches} transaksi memiliki jenis berbeda
                dari kategorinya. Laporan mengikuti arah kategori yang
                terdaftar.
              </Notice>
            )}
            {[...model.incomeCategoryRows, ...model.expenseCategoryRows].some(
              (row) => row.unclassified,
            ) && (
              <Notice>
                Transaksi tanpa kategori terverifikasi dikelompokkan mengikuti
                jenis transaksinya.
              </Notice>
            )}
            <Metrics
              items={[
                {
                  label: "Pemasukan",
                  value: "+" + fmtMoney(model.income),
                  tone: "positive",
                  note: "CREDIT berdasarkan kategori",
                },
                {
                  label: "Pengeluaran",
                  value: "−" + fmtMoney(model.expense),
                  tone: "negative",
                  note: "DEBIT berdasarkan kategori",
                },
                {
                  label: "Selisih",
                  value: fmtMoney(model.net),
                  note: `${rows.length} transaksi`,
                },
                {
                  label: "Rata-rata keluar / bulan",
                  value: fmtMoney(model.avgMonthlyExpense),
                  note: "Rentang bulan inklusif",
                },
              ]}
            />
            <div className="two-columns">
              {[
                ["income", "CREDIT / Pemasukan", model.incomeCategoryRows],
                ["expense", "DEBIT / Pengeluaran", model.expenseCategoryRows],
              ].map(([kind, title, data]) => (
                <Panel key={kind} title={title}>
                  <CategoryBars rows={data} tone={kind} />
                  <DataTable
                    rows={data}
                    rowKey={(row) => row.id ?? row.name}
                    columns={categoryColumns}
                  />
                </Panel>
              ))}
            </div>
            <Panel title="Arus kas bulanan">
              <TrendChart rows={model.months.slice(-12)} />
              <DataTable
                rows={model.months.slice(-12).reverse()}
                columns={[
                  { key: "month", label: "Bulan" },
                  {
                    key: "income",
                    label: "Pemasukan",
                    numeric: true,
                    render: (row) => <Money value={row.income} direction={1} />,
                  },
                  {
                    key: "expense",
                    label: "Pengeluaran",
                    numeric: true,
                    render: (row) => (
                      <Money value={row.expense} direction={2} />
                    ),
                  },
                  {
                    key: "net",
                    label: "Selisih",
                    numeric: true,
                    render: (row) => (
                      <Money value={row.income - row.expense} signed />
                    ),
                  },
                  { key: "count", label: "Trx", numeric: true },
                ]}
              />
            </Panel>
            {[1, 2].map((type) => (
              <Panel
                key={type}
                title={
                  type === 1
                    ? "Transaksi CREDIT · Pemasukan"
                    : "Transaksi DEBIT · Pengeluaran"
                }
              >
                <DataTable
                  rows={rows.filter(
                    (row) => effectiveCategoryType(row, byId) === type,
                  )}
                  columns={[
                    {
                      key: "transactionDate",
                      label: "Tanggal",
                      render: (row) => fmtDateTime(row.transactionDate),
                    },
                    {
                      key: "name",
                      label: "Keterangan",
                      render: (row) => (
                        <>
                          {row.name}
                          <small className="subtext">
                            {byId.get(Number(row.category?.id))
                              ?.category_name ||
                              row.category?.category_name ||
                              "Tanpa kategori"}
                          </small>
                        </>
                      ),
                    },
                    {
                      key: "nominal",
                      label: "Nominal",
                      numeric: true,
                      render: (row) => (
                        <Money value={row.nominal} direction={type} />
                      ),
                    },
                  ]}
                />
              </Panel>
            ))}
          </>
        )}
      </Resource>
    </>
  );
}
