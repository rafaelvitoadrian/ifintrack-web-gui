import React, { useEffect, useRef, useState } from "react";
import { Icon } from "../components/Icon.jsx";
import { API } from "../services/api.js";
import { CFG } from "../services/config.js";
import { useApp } from "../store/AppProvider.jsx";
import { errorText } from "../utils/errors.js";
import { useSettled, useTransactionPage } from "../hooks/useAccountData.js";
import { fmtMoney, fmtDateTime } from "../utils/format.js";
import { useTransactionEditor } from "../hooks/useTransactionEditor.js";
import { useDelete } from "../hooks/useDelete.js";
import { useTransfer } from "../hooks/useTransfer.js";
import {
  Button,
  DataTable,
  Direction,
  Money,
  Notice,
  PageHeader,
  Pager,
  Panel,
  RefreshButton,
  Resource,
  RowLink,
  useDialogs,
} from "../components/ui.jsx";
import { QuickEntryButton } from "../components/QuickEntry.jsx";
import { RecordDetails } from "../components/RecordDetails.jsx";

export function transactionColumns(categories = [], onOpen, action) {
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
              row.transfer
                ? "entry-symbol"
                : Number(row.jenis) === 1
                  ? "entry-symbol in"
                  : "entry-symbol out"
            }
          >
            <Icon
              name={
                row.transfer
                  ? "integrasi"
                  : Number(row.jenis) === 1
                    ? "up"
                    : "expense"
              }
              size={18}
            />
          </span>
          <div>
            <RowLink onClick={() => onOpen(row)}>{row.name || "—"}</RowLink>
            <small className="subtext">
              {(row.transfer && "Antar kantong") ||
                row.category?.category_name ||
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
      render: (row) => <Direction value={row.jenis} transfer={row.transfer} />,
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
  const { account, tabs, notify, can, refresh } = useApp();
  const dialogs = useDialogs();
  const [query, setQuery] = useState(tabs.active.params?.query || "");
  const [direction, setDirection] = useState("");
  const [order, setOrder] = useState("newest");
  const [page, setPage] = useState(1);
  const search = useSettled(query.trim());
  const resource = useTransactionPage({
    page,
    search,
    jenis: direction,
    sort_order: order === "newest" ? "desc" : "asc",
  });
  const handledDetail = useRef(null);
  useEffect(() => {
    if (tabs.active.params?.query != null) {
      setQuery(tabs.active.params.query);
      setPage(1);
    }
  }, [tabs.active.params?.query]);
  const {
    rows = [],
    total = 0,
    pages = 0,
    income = 0,
    expense = 0,
    categories = [],
  } = resource.data || {};
  const { categoryError } = resource;
  // The last page can disappear after a filter or a deletion.
  useEffect(() => {
    if (resource.data && !resource.updating && page > Math.max(pages, 1))
      setPage(Math.max(pages, 1));
  }, [resource.data, resource.updating, page, pages]);
  const edit = useTransactionEditor(resource);
  const transfer = useTransfer();
  const remove = useDelete(
    "transaksi",
    "transaksi",
    API.deleteTransaksi,
    () => {
      resource.reload();
      refresh();
    },
  );
  async function detail(row) {
    let record = row;
    let warning = "";
    try {
      record = (await API.getTransaksi(account.id, row.id)) || row;
    } catch (error) {
      if (!row.name) return notify(error, "danger");
      warning = "Detail gagal dimuat; menampilkan data daftar.";
    }
    dialogs.open({
      title: `Detail transaksi ${CFG.development ? `#${row.id}` : record.name}`,
      render: (close) => (
        <div className="stack">
          {warning && <Notice tone="warn">{warning}</Notice>}
          <RecordDetails record={record} />
          <div className="actions">
            {!record.transfer && (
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
            )}
            <Button
              permission="transaksi"
              access="initiate"
              variant="danger"
              onClick={() => {
                close();
                remove(
                  record.id,
                  record.name,
                  record.transfer
                    ? `${fmtMoney(record.nominal)} pada ${fmtDateTime(record.transactionDate)}. Catatan di kedua kantong terhapus dan saldonya kembali. Biaya transfer dihapus terpisah.`
                    : `${fmtMoney(record.nominal)} pada ${fmtDateTime(record.transactionDate)}. Saldo kantong ikut disesuaikan.`,
                );
              }}
            >
              Hapus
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
                      notify(error, "danger");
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
      detail(rows.find((item) => Number(item.id) === Number(id)) || { id });
    }
  }, [resource.data, tabs.active.params?.detailId]);
  return (
    <>
      <PageHeader
        title="Transaksi"
        subtitle={[account.name, account.accountNumber]
          .filter(Boolean)
          .join(" · ")}
      >
        <Button
          permission="transaksi"
          access="initiate"
          variant="primary"
          icon="plus"
          disabled={resource.loading}
          onClick={() => edit()}
        >
          Catat transaksi
        </Button>
        <QuickEntryButton categories={categories} disabled={!resource.data} />
        {transfer && (
          <Button icon="integrasi" onClick={transfer}>
            Transfer
          </Button>
        )}
        <RefreshButton onClick={resource.reload} />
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
            {resource.data && `${total.toLocaleString("id-ID")} transaksi`}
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
              setPage(1);
            }}
          />
          <select
            aria-label="Filter jenis"
            value={direction}
            onChange={(event) => {
              setDirection(event.target.value);
              setPage(1);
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
            onChange={(event) => {
              setOrder(event.target.value);
              setPage(1);
            }}
          >
            <option value="newest">Terbaru dahulu</option>
            <option value="oldest">Terlama dahulu</option>
          </select>
          {(query || direction) && (
            <Button
              onClick={() => {
                setDirection("");
                setQuery("");
                setPage(1);
              }}
            >
              Hapus filter
            </Button>
          )}
        </div>
        {categoryError && (
          <Notice tone="warn">
            Kategori gagal dimuat: {errorText(categoryError)}
          </Notice>
        )}
        <Resource resource={resource}>
          <DataTable
            caption="Daftar transaksi"
            empty={
              query || direction
                ? "Tidak ada transaksi yang cocok. Coba ubah filter."
                : "Belum ada transaksi di kantong ini."
            }
            rows={rows}
            columns={transactionColumns(categories, detail, (row) => (
              <div className="actions">
                <Button variant="quiet" onClick={() => detail(row)}>
                  Detail
                </Button>
                {!row.transfer && (
                  <Button
                    variant="quiet"
                    permission="transaksi"
                    access="initiate"
                    onClick={() => edit(row)}
                  >
                    Edit
                  </Button>
                )}
              </div>
            ))}
          />
          <Pager
            page={page}
            pages={pages}
            onPage={setPage}
            busy={resource.updating}
          />
        </Resource>
      </Panel>
    </>
  );
}
