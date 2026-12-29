import React, { useEffect, useRef, useState } from "react";
import { Icon } from "../components/Icon.jsx";
import { API } from "../services/api.js";
import { CFG } from "../services/config.js";
import { useApp } from "../store/AppProvider.jsx";
import { useAccountData } from "../hooks/useAccountData.js";
import { fmtMoney, fmtDateTime } from "../utils/format.js";
import { useTransactionEditor } from "../hooks/useTransactionEditor.js";
import {
  Button,
  DataTable,
  Direction,
  Money,
  Notice,
  PageHeader,
  Panel,
  Resource,
  useDialogs,
} from "../components/ui.jsx";
import { RecordDetails } from "../components/RecordDetails.jsx";

export function transactionColumns(categories = [], action) {
  return [
    {
      key: "transactionDate",
      label: "Tanggal",
      render: (row) => fmtDateTime(row.transactionDate),
    },
    {
      key: "name",
      label: "Transaksi",
      render: (row) => (
        <div className="entry-title">
          <span
            className={
              Number(row.jenis) === 1 ? "entry-symbol in" : "entry-symbol out"
            }
          >
            <Icon name={Number(row.jenis) === 1 ? "up" : "expense"} size={18} />
          </span>
          <div>
            <strong>{row.name || "—"}</strong>
            <small className="subtext">
              {row.category?.category_name ||
                categories.find(
                  (category) =>
                    Number(category.id) === Number(row.category?.id),
                )?.category_name ||
                "Tanpa kategori"}
            </small>
          </div>
        </div>
      ),
    },
    {
      key: "jenis",
      label: "Jenis",
      render: (row) => <Direction value={row.jenis} />,
    },
    {
      key: "nominal",
      label: "Nominal",
      numeric: true,
      render: (row) => (
        <Money value={row.nominal} direction={Number(row.jenis)} />
      ),
    },
    { key: "internalreference", label: "Referensi internal" },
    ...(action ? [{ key: "actions", label: "Aksi", render: action }] : []),
  ];
}
export default function Transactions() {
  const { account, tabs, notify, can } = useApp();
  const resource = useAccountData();
  const dialogs = useDialogs();
  const [query, setQuery] = useState(tabs.active.params?.query || "");
  const [direction, setDirection] = useState("");
  const [order, setOrder] = useState("newest");
  const [limit, setLimit] = useState(100);
  const handledDetail = useRef(null);
  useEffect(() => {
    if (tabs.active.params?.query != null) {
      setQuery(tabs.active.params.query);
      setLimit(100);
    }
  }, [tabs.active.params?.query]);
  const {
    transactions = [],
    categories = [],
    categoryError,
  } = resource.data || {};
  const edit = useTransactionEditor(resource);
  async function detail(row) {
    let record = row;
    let warning = "";
    try {
      record = (await API.getTransaksi(account.id, row.id)) || row;
    } catch {
      warning = "Detail gagal dimuat; menampilkan data daftar.";
    }
    dialogs.open({
      title: `Detail transaksi ${CFG.development ? `#${row.id}` : row.name}`,
      render: (close) => (
        <div className="stack">
          {warning && <Notice tone="warn">{warning}</Notice>}
          <RecordDetails record={record} />
          <div className="actions">
            <Button
              permission="transaksi"
              access="initiate"
              onClick={() => {
                close();
                edit(record);
              }}
            >
              Edit
            </Button>
            {can("integrasi", "initiate") && (
              <Button
                onClick={async () => {
                  if (
                    await dialogs.confirm({
                      title: "Replay settlement",
                      message:
                        "Kirim ulang SEMUA transaksi pending ke settlement?",
                      detail: CFG.notes.integrationReplay,
                      danger: true,
                    })
                  ) {
                    try {
                      const result = await API.replaySettlement();
                      notify(
                        `${result.data?.size ?? "?"} transaksi dikirim ulang.`,
                      );
                    } catch (error) {
                      notify(error.message, "danger");
                    }
                  }
                }}
              >
                Kirim ke settlement
              </Button>
            )}
          </div>
        </div>
      ),
    });
  }
  useEffect(() => {
    const id = tabs.active.params?.detailId;
    if (id && resource.data && handledDetail.current !== id) {
      handledDetail.current = id;
      const row = transactions.find((item) => Number(item.id) === Number(id));
      if (row) detail(row);
    }
  }, [resource.data, tabs.active.params?.detailId]);
  const rows = transactions
    .filter(
      (row) =>
        (!direction || String(row.jenis) === direction) &&
        [
          row.name,
          row.description,
          row.internalreference,
          row.externalreference,
          row.nominal,
          row.category?.category_name,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort(
      (a, b) =>
        (order === "newest" ? -1 : 1) *
        String(a.transactionDate || "").localeCompare(
          String(b.transactionDate || ""),
        ),
    );
  const income = rows
    .filter((row) => Number(row.jenis) === 1)
    .reduce((sum, row) => sum + Number(row.nominal || 0), 0);
  const expense = rows
    .filter((row) => Number(row.jenis) === 2)
    .reduce((sum, row) => sum + Number(row.nominal || 0), 0);
  return (
    <>
      <PageHeader
        title="Transaksi"
        subtitle={`${account.name} · ${account.accountNumber}`}
      >
        <Button
          permission="transaksi"
          access="initiate"
          variant="primary"
          disabled={resource.loading}
          onClick={() => edit()}
        >
          + Catat transaksi
        </Button>
        <Button onClick={resource.reload}>Muat ulang</Button>
      </PageHeader>
      {resource.data && (
        <section className="ledger-summary" aria-label="Ringkasan hasil filter">
          <div>
            <span>Arus kas bersih</span>
            <strong>{fmtMoney(income - expense)}</strong>
          </div>
          <div>
            <span>
              <Icon name="up" size={16} /> Pemasukan
            </span>
            <strong className="positive">{fmtMoney(income)}</strong>
          </div>
          <div>
            <span>
              <Icon name="expense" size={16} /> Pengeluaran
            </span>
            <strong className="negative">{fmtMoney(expense)}</strong>
          </div>
        </section>
      )}
      <Panel
        title="Buku transaksi"
        className="entry-list"
        actions={
          <span className="result-count" role="status">
            {rows.length} dari {transactions.length} transaksi
          </span>
        }
      >
        <div className="toolbar">
          <input
            type="search"
            aria-label="Cari transaksi"
            placeholder="Cari nama, referensi, nominal…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(100);
            }}
          />
          <select
            aria-label="Filter jenis"
            value={direction}
            onChange={(event) => {
              setDirection(event.target.value);
              setLimit(100);
            }}
          >
            <option value="">Semua jenis</option>
            {CFG.direction.map((item) => (
              <option key={item.value} value={item.value}>
                {item.short}
              </option>
            ))}
          </select>
          <select
            aria-label="Urutan transaksi"
            value={order}
            onChange={(e) => setOrder(e.target.value)}
          >
            <option value="newest">Terbaru dahulu</option>
            <option value="oldest">Terlama dahulu</option>
          </select>
          {(query || direction) && (
            <Button
              onClick={() => {
                setDirection("");
                setQuery("");
                setLimit(100);
              }}
            >
              Hapus filter
            </Button>
          )}
        </div>
        {categoryError && (
          <Notice tone="warn">
            Kategori gagal dimuat: {categoryError.message}
          </Notice>
        )}
        <Resource resource={resource}>
          <DataTable
            caption="Daftar transaksi"
            empty={
              transactions.length
                ? "Tidak ada transaksi yang cocok. Coba ubah filter."
                : "Belum ada transaksi di kantong ini."
            }
            rows={rows.slice(0, limit)}
            columns={transactionColumns(categories, (row) => (
              <div className="actions">
                <Button onClick={() => detail(row)}>Detail</Button>
                <Button
                  permission="transaksi"
                  access="initiate"
                  onClick={() => edit(row)}
                >
                  Edit
                </Button>
              </div>
            ))}
          />
          {rows.length > limit && (
            <div className="panel-body">
              <Button onClick={() => setLimit((value) => value + 100)}>
                Tampilkan {Math.min(100, rows.length - limit)} lagi
              </Button>
              <span>
                {" "}
                {limit} dari {rows.length}
              </span>
            </div>
          )}
        </Resource>
      </Panel>
    </>
  );
}
