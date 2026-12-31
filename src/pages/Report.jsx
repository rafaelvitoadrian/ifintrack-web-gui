import React, { useState } from "react";
import { useApp } from "../store/AppProvider.jsx";
import { useReport, useTransactionPage } from "../hooks/useAccountData.js";
import {
  addDays,
  monthStart,
  periodOf,
  rangeText,
  shiftPeriod,
  today,
} from "../utils/period.js";
import { balanceHistory } from "../utils/report.js";
import { fmtMoney, fmtDateTime } from "../utils/format.js";
import {
  Button,
  DataTable,
  Field,
  Money,
  Notice,
  PageHeader,
  Pager,
  Panel,
  RefreshButton,
  Resource,
  RowLink,
} from "../components/ui.jsx";
import {
  CategoryBars,
  CategoryDonut,
  ColumnChart,
  LineChart,
  Metrics,
  expenseSeries,
  incomeSeries,
} from "../components/Charts.jsx";
import { DateInput } from "../components/DateInput.jsx";

const sections = {
  summary: "Ringkasan",
  expense: "Pengeluaran",
  income: "Pemasukan",
  trend: "Tren",
  transactions: "Transaksi",
};
const units = {
  day: "Hari",
  week: "Minggu",
  month: "Bulan",
  quarter: "Kuartal",
  year: "Tahun",
  all: "Semua periode",
  custom: "Pilih tanggal",
};
const types = { expense: 2, income: 1 };
const directions = { expense: expenseSeries, income: incomeSeries };
const netSeries = { key: "net", label: "Selisih", plain: true };

export default function Report() {
  const { account, tabs, refresh } = useApp();
  const opened = tabs.active.params || {};
  const [section, setSection] = useState(opened.section || "summary");
  const [category, setCategory] = useState(opened.category || null);
  const [period, setPeriod] = useState({
    unit: opened.unit || "month",
    anchor: today(),
  });
  const range =
    period.unit === "custom" ? period : periodOf(period.unit, period.anchor);
  const resource = useReport({ from: range.from, to: range.to });
  const { model, categories = [] } = resource.data || {};
  const open = (next, row = null) => {
    setSection(next);
    setCategory(row);
  };
  return (
    <>
      <PageHeader
        title="Laporan & Analitik"
        subtitle={`${account.name} · ${account.accountNumber}`}
      >
        <RefreshButton onClick={refresh} />
      </PageHeader>
      <div
        className="section-switch report-sections"
        role="group"
        aria-label="Bagian laporan"
      >
        {Object.entries(sections).map(([key, label]) => (
          <Button
            key={key}
            aria-pressed={section === key}
            onClick={() => open(key)}
          >
            {label}
          </Button>
        ))}
      </div>
      {section === "trend" ? (
        <Trends categories={categories} />
      ) : (
        <>
          <PeriodBar period={period} range={range} onChange={setPeriod} />
          <Resource resource={resource}>
            {!model ? (
              <div role="alert">
                <Notice tone="danger">
                  Tanggal mulai harus sebelum atau sama dengan tanggal akhir.
                </Notice>
              </div>
            ) : (
              <>
                {resource.categoryError && (
                  <Notice tone="warn">
                    Daftar kategori gagal dimuat. Nama dari transaksi digunakan
                    sebagai acuan.
                  </Notice>
                )}
                {model.mismatched > 0 && (
                  <Notice tone="warn">
                    {model.mismatched} transaksi memiliki jenis berbeda dari
                    kategorinya. Laporan mengikuti arah kategori yang terdaftar.
                  </Notice>
                )}
                {section === "summary" && (
                  <Summary model={model} onOpen={open} />
                )}
                {types[section] &&
                  (category ? (
                    <CategoryReport
                      key={category.id}
                      kind={section}
                      category={category}
                      range={range}
                      categories={categories}
                      onBack={() => setCategory(null)}
                    />
                  ) : (
                    <Direction
                      kind={section}
                      model={model}
                      onSelect={setCategory}
                    />
                  ))}
                {section === "transactions" && (
                  <Transactions range={range} categories={categories} />
                )}
              </>
            )}
          </Resource>
        </>
      )}
    </>
  );
}

/** Which calendar period the report covers, and the way to its neighbours. */
function PeriodBar({ period, range, onChange }) {
  const { unit, anchor } = period;
  const now = today();
  const fixed = unit === "all" || unit === "custom";
  const current = !fixed && range.from <= now && range.to >= now;
  return (
    <div className="period-bar">
      <Field label="Rentang">
        <select
          value={unit}
          onChange={(event) => {
            const next = event.target.value;
            onChange(
              next === "custom"
                ? { unit: next, from: range.from, to: range.to, anchor: now }
                : // Another unit keeps looking at the same time.
                  { unit: next, anchor: current || fixed ? now : anchor },
            );
          }}
        >
          {Object.entries(units).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      {unit === "custom" ? (
        ["from", "to"].map((key) => {
          const label = key === "from" ? "Dari tanggal" : "Sampai tanggal";
          return (
            <Field key={key} label={label}>
              <DateInput
                label={label}
                type="date"
                value={period[key]}
                onChange={(event) =>
                  onChange({ ...period, [key]: event.target.value })
                }
              />
            </Field>
          );
        })
      ) : (
        <div className="period-steps">
          {!fixed && (
            <Button
              icon="previous"
              aria-label={`${units[unit]} sebelumnya`}
              onClick={() =>
                onChange({ unit, anchor: shiftPeriod(unit, anchor, -1) })
              }
            />
          )}
          <strong role="status">{range.label}</strong>
          {!fixed && (
            <Button
              icon="next"
              aria-label={`${units[unit]} berikutnya`}
              disabled={range.to >= now}
              onClick={() =>
                onChange({ unit, anchor: shiftPeriod(unit, anchor, 1) })
              }
            />
          )}
          {!fixed && !current && (
            <Button
              variant="quiet"
              onClick={() => onChange({ unit, anchor: now })}
            >
              {unit === "day" ? "Hari ini" : `${units[unit]} ini`}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function Summary({ model, onOpen }) {
  const flow = [
    {
      label: "Pemasukan",
      value: "+" + fmtMoney(model.income),
      tone: "positive",
    },
    {
      label: "Pengeluaran",
      value: "−" + fmtMoney(model.expense),
      tone: "negative",
    },
  ];
  return (
    <>
      <Metrics
        items={
          model.closing === null
            ? [
                ...flow,
                { label: "Selisih", value: fmtMoney(model.net) },
                {
                  label: "Transaksi",
                  value: model.count.toLocaleString("id-ID"),
                },
              ]
            : [
                { label: "Saldo awal", value: fmtMoney(model.opening) },
                ...flow,
                {
                  label: "Saldo akhir",
                  value: fmtMoney(model.closing),
                  note:
                    model.transfers !== 0 &&
                    `${fmtMoney(Math.abs(model.transfers))} ${model.transfers > 0 ? "masuk dari" : "keluar ke"} kantong lain`,
                },
              ]
        }
      />
      <Panel
        title="Pemasukan dan pengeluaran"
        actions={
          <span>
            Selisih <Money value={model.net} signed />
          </span>
        }
      >
        <Flow
          model={model}
          label="Pemasukan dan pengeluaran"
          series={[incomeSeries, expenseSeries, netSeries]}
        />
      </Panel>
      <div className="two-columns">
        {Object.keys(types).map((kind) => (
          <Panel
            key={kind}
            title={`${sections[kind]} per kategori`}
            actions={
              <Button
                variant="quiet"
                aria-label={`Rincian ${sections[kind].toLowerCase()}`}
                onClick={() => onOpen(kind)}
              >
                Rincian
              </Button>
            }
          >
            {model.rows[kind].length === 1 ? (
              <CategoryBars
                rows={model.rows[kind]}
                tone={kind}
                onSelect={(row) => onOpen(kind, row)}
              />
            ) : (
              <CategoryDonut
                rows={model.rows[kind]}
                total={model[kind]}
                label={sections[kind].toLowerCase()}
                onSelect={(row) => onOpen(kind, row)}
              />
            )}
          </Panel>
        ))}
      </div>
    </>
  );
}

/** Columns per day, month or year; one transaction day needs no chart. */
function Flow({ model, ...props }) {
  if (!model.count)
    return (
      <p className="empty">Belum ada transaksi. Pilih periode lain di atas.</p>
    );
  if (model.buckets.length < 2)
    return (
      <p className="empty">Pilih rentang lebih dari satu hari untuk grafik.</p>
    );
  return <ColumnChart rows={model.buckets} {...props} />;
}

/** Total, average and time chart of one direction, for all or one category. */
function DirectionTrend({ kind, model, title }) {
  const average = {
    label: `Rata-rata per ${model.averageUnit}`,
    value: model.average[kind],
  };
  return (
    <Panel title={title}>
      <div className="report-lead">
        <strong className="money">{fmtMoney(model[kind])}</strong>
        <small>{model.count.toLocaleString("id-ID")} transaksi</small>
      </div>
      <Flow
        model={model}
        label={title}
        series={[directions[kind]]}
        reference={average.value > 0 ? average : null}
      />
    </Panel>
  );
}

function Direction({ kind, model, onSelect }) {
  const rows = model.rows[kind];
  const count = rows.reduce((sum, row) => sum + row.count, 0);
  return (
    <div className="two-columns">
      <DirectionTrend
        kind={kind}
        model={{ ...model, count }}
        title={`Tren ${sections[kind].toLowerCase()}`}
      />
      <Panel title="Per kategori">
        <CategoryBars rows={rows} tone={kind} onSelect={onSelect} />
      </Panel>
    </div>
  );
}

function CategoryReport({ kind, category, range, categories, onBack }) {
  const resource = useReport(
    { from: range.from, to: range.to, category: category.id },
    false,
  );
  const model = resource.data?.model;
  return (
    <>
      <div className="report-back">
        <Button icon="previous" autoFocus onClick={onBack}>
          Semua kategori
        </Button>
      </div>
      <Resource resource={resource}>
        {model && (
          <DirectionTrend kind={kind} model={model} title={category.name} />
        )}
      </Resource>
      <TransactionPanel
        title={`Transaksi ${category.name}`}
        key={`${range.from}:${range.to}`}
        query={{
          date_from: range.from,
          date_to: range.to,
          category_id: category.id,
        }}
        categories={categories}
      />
    </>
  );
}

const measures = {
  expense: { ...expenseSeries, chart: ColumnChart },
  income: { ...incomeSeries, chart: ColumnChart },
  net: {
    key: "net",
    label: "Selisih",
    color: "var(--accent)",
    chart: ColumnChart,
  },
  balance: {
    key: "balance",
    label: "Saldo akhir bulan",
    color: "var(--accent)",
    chart: LineChart,
  },
};

/** One measure month by month, however long ago the other sections look. */
function Trends({ categories }) {
  const [kind, setKind] = useState("expense");
  const [category, setCategory] = useState("");
  const [months, setMonths] = useState(6);
  const now = today();
  const from = monthStart(now, 1 - months);
  const to = addDays(monthStart(now, 1), -1);
  const resource = useReport({ from, to, category }, false);
  const model = resource.data?.model;
  const choices = categories.filter(
    (row) => !types[kind] || Number(row.category_type) === types[kind],
  );
  const history = model
    ? model.closing === null
      ? model.buckets
      : balanceHistory(model)
    : [];
  const { chart: Chart, ...series } = measures[kind];
  const rows = history.map((row, index) => ({
    ...row,
    change: index ? row[kind] - history[index - 1][kind] : null,
  }));
  const missing = kind === "balance" && model?.closing === null;
  const average =
    types[kind] && model?.average[kind] > 0
      ? { label: "Rata-rata per bulan", value: model.average[kind] }
      : null;
  return (
    <>
      <div className="period-bar">
        <Field label="Yang dilihat">
          <select
            value={kind}
            onChange={(event) => {
              setKind(event.target.value);
              setCategory("");
            }}
          >
            {Object.entries(measures).map(([key, item]) => (
              <option key={key} value={key}>
                {item.label}
              </option>
            ))}
          </select>
        </Field>
        {types[kind] && (
          <Field label="Kategori">
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              <option value="">Semua kategori</option>
              {choices.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.category_name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Rentang">
          <select
            value={months}
            onChange={(event) => setMonths(Number(event.target.value))}
          >
            {[3, 6, 12, 24].map((count) => (
              <option key={count} value={count}>
                {count} bulan terakhir
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Resource resource={resource}>
        {missing ? (
          <Notice>
            Server ini belum mengirim saldo per periode. Perbarui backend untuk
            melihat tren saldo.
          </Notice>
        ) : (
          model && (
            <Panel title={`${series.label}, ${rangeText(from, to)}`}>
              <Chart
                key={kind}
                rows={rows}
                label={`Tren ${series.label.toLowerCase()}`}
                series={[
                  series,
                  {
                    key: "change",
                    label: "Perubahan dari bulan sebelumnya",
                    plain: true,
                  },
                ]}
                reference={average}
              />
            </Panel>
          )
        )}
      </Resource>
    </>
  );
}

function Transactions({ range, categories }) {
  const [order, setOrder] = useState("newest");
  return (
    <>
      <div className="period-bar">
        <Field label="Urutan transaksi">
          <select
            value={order}
            onChange={(event) => setOrder(event.target.value)}
          >
            <option value="newest">Terbaru dahulu</option>
            <option value="oldest">Terlama dahulu</option>
          </select>
        </Field>
      </div>
      {Object.entries(types).map(([kind, type]) => (
        <TransactionPanel
          key={`${kind}:${range.from}:${range.to}:${order}`}
          title={`Transaksi ${sections[kind].toLowerCase()}`}
          query={{
            date_from: range.from,
            date_to: range.to,
            jenis: String(type),
            sort_order: order === "oldest" ? "asc" : "desc",
          }}
          categories={categories}
        />
      ))}
    </>
  );
}

/** Transactions that match `query`, a page at a time. */
function TransactionPanel({ title, query, categories }) {
  const { go } = useApp();
  const [page, setPage] = useState(1);
  const resource = useTransactionPage({ ...query, page }, false);
  const names = new Map(
    categories.map((row) => [Number(row.id), row.category_name]),
  );
  return (
    <Panel title={title}>
      <Resource resource={resource}>
        <DataTable
          caption={title}
          rows={resource.data?.rows}
          columns={[
            {
              key: "name",
              label: "Keterangan",
              render: (row) => (
                <>
                  <RowLink
                    onClick={() => go("transaksi", { detailId: row.id })}
                  >
                    {row.name || "Tanpa nama"}
                  </RowLink>
                  {!query.category_id && (
                    <small className="subtext">
                      {names.get(Number(row.category?.id)) ||
                        row.category?.category_name ||
                        "Tanpa kategori"}
                    </small>
                  )}
                </>
              ),
            },
            {
              key: "transactionDate",
              label: "Tanggal",
              render: (row) => fmtDateTime(row.transactionDate),
            },
            {
              key: "nominal",
              label: "Nominal",
              numeric: true,
              render: (row) => (
                <Money value={row.nominal} direction={Number(row.jenis)} />
              ),
            },
          ]}
        />
        <Pager
          page={page}
          pages={resource.data?.pages ?? 0}
          onPage={setPage}
          busy={resource.updating}
        />
      </Resource>
    </Panel>
  );
}
