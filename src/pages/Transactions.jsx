import React, { useEffect, useRef, useState } from "react";
import { API } from "../services/api.js";
import { CFG } from "../services/config.js";
import { useApp } from "../store/AppProvider.jsx";
import { useAccountData } from "../hooks/useAccountData.js";
import { fmtDateTime, toDateTimeLocal } from "../utils/format.js";
import { transactionPayload } from "../utils/transactions.js";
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
        <>
          <strong>{row.name || "—"}</strong>
          <small className="subtext">
            {row.category?.category_name ||
              categories.find(
                (category) => Number(category.id) === Number(row.category?.id),
              )?.category_name ||
              "Tanpa kategori"}
          </small>
        </>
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
  const { account, tabs, refresh, notify, can } = useApp();
  const resource = useAccountData();
  const dialogs = useDialogs();
  const [query, setQuery] = useState(tabs.active.params?.query || "");
  const [direction, setDirection] = useState("");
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
  function edit(row) {
    if (!can("transaksi", "initiate")) return;
    dialogs.form({
      permission: "transaksi",
      title: row
        ? `Edit transaksi ${CFG.development ? `#${row.id}` : row.name}`
        : "Catat Transaksi",
      note: CFG.development
        ? row
          ? CFG.notes.transaksiImmutables
          : "Transaksi akan diteruskan ke settlement engine setelah tersimpan."
        : null,
      fields: [
        ...(row
          ? [
              {
                name: "internalreference",
                label: "Referensi internal",
                readonly: true,
                value: row.internalreference || "",
              },
            ]
          : []),
        {
          name: "name",
          label: "Nama transaksi",
          required: true,
          value: row?.name || "",
        },
        {
          name: "description",
          label: "Keterangan",
          type: "textarea",
          value: row?.description || "",
        },
        {
          name: "jenis",
          label: "Jenis",
          type: "select",
          required: true,
          value: row?.jenis || 1,
          options: CFG.direction,
        },
        {
          name: "category_id",
          label: "Kategori",
          type: "select",
          value: row?.category?.id || "",
          options: [
            { value: "", label: "Tanpa kategori" },
            ...categories.map((category) => ({
              value: category.id,
              label: `${category.category_name} (${Number(category.category_type) === 1 ? "CREDIT" : "DEBIT"})`,
            })),
          ],
        },
        {
          name: "nominal",
          label: "Nominal",
          type: "number",
          required: true,
          step: "any",
          min: row ? undefined : 0,
          value: row?.nominal ?? "",
        },
        {
          name: "transactionDate",
          label: "Tanggal transaksi",
          type: "datetime-local",
          required: true,
          value: toDateTimeLocal(row?.transactionDate || new Date()),
        },
        {
          name: "externalreference",
          label: "Referensi eksternal",
          readonly: !!row,
          value: row?.externalreference || "",
        },
      ],
      onSubmit: async (values) => {
        const payload = transactionPayload(values, account.id, row);
        if (row) await API.updateTransaksi(payload);
        else await API.createTransaksi(payload);
        refresh();
        resource.reload();
        notify("Transaksi berhasil disimpan.");
      },
    });
  }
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
  const rows = transactions.filter(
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
  );
  const income = transactions
    .filter((row) => Number(row.jenis) === 1)
    .reduce((sum, row) => sum + Number(row.nominal || 0), 0);
  const expense = transactions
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
      <Panel
        title="Buku transaksi"
        actions={
          <>
            <Money value={income} direction={1} />
            <Money value={expense} direction={2} />
            <span>
              Net <Money value={income - expense} signed />
            </span>
          </>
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
          <span>
            {rows.length} / {transactions.length} baris
          </span>
        </div>
        {categoryError && (
          <Notice tone="warn">
            Kategori gagal dimuat: {categoryError.message}
          </Notice>
        )}
        <Resource resource={resource}>
          <DataTable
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
