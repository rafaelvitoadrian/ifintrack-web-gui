import React, { useState } from "react";
import { API } from "../services/api.js";
import { CFG } from "../services/config.js";
import { useResource } from "../hooks/useResource.js";
import { useDelete } from "../hooks/useDelete.js";
import { useApp } from "../store/AppProvider.jsx";
import { fmtDateTime } from "../utils/format.js";
import {
  Button,
  DataTable,
  Direction,
  Notice,
  PageHeader,
  Panel,
  Resource,
  useDialogs,
} from "../components/ui.jsx";
import { RecordDetails } from "../components/RecordDetails.jsx";
export default function Categories() {
  const { account, revision, session, notify, can } = useApp();
  const resource = useResource(
    (signal) => API.listKategori(account.id, { signal }),
    [account.id, revision, session.host],
  );
  const dialogs = useDialogs();
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const remove = useDelete("kategori", "kategori", API.deleteKategori, () =>
    resource.reload(),
  );
  const list = resource.data || [];
  const filtered = list.filter(
    (row) =>
      (!type || String(row.category_type) === type) &&
      String(row.category_name)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const counts = new Map();
  list.forEach((row) =>
    counts.set(row.category_name, (counts.get(row.category_name) || 0) + 1),
  );
  const duplicates = [...counts].filter(([, count]) => count > 1);
  function edit(row) {
    if (!can("kategori", "initiate")) return;
    dialogs.form({
      permission: "kategori",
      title: row ? `Edit kategori ${row.category_name}` : "Buat Kategori",
      note: CFG.development
        ? row
          ? CFG.notes.categoryImmutables
          : "Pemasukan = CREDIT; pengeluaran = DEBIT."
        : null,
      fields: [
        {
          name: "category_name",
          label: "Nama kategori",
          required: true,
          value: row?.category_name || "",
        },
        {
          name: "category_type",
          label: "Arah kategori",
          type: "select",
          value: row?.category_type || 1,
          options: CFG.direction.map(({ value, short }) => ({
            value,
            label: short,
          })),
        },
      ],
      onSubmit: async (values) => {
        const payload = {
          ...(row ? { id: row.id } : {}),
          category_name: values.category_name.trim(),
          category_type: Number(values.category_type),
          akunKeuangan: { id: Number(account.id) },
        };
        if (row) await API.updateKategori(payload);
        else await API.createKategori(payload);
        resource.reload();
        notify("Kategori disimpan.");
      },
    });
  }
  async function detail(row) {
    let record = row;
    let warning = "";
    try {
      record = (await API.getKategori(account.id, row.id)) || row;
    } catch {
      warning = "Detail gagal dimuat; menampilkan data daftar.";
    }
    dialogs.open({
      title: `Kategori ${row.category_name}`,
      render: (close) => (
        <>
          <p>{warning}</p>
          <RecordDetails record={record} hideIds />
          <div className="actions">
            <Button
              permission="kategori"
              access="initiate"
              onClick={() => {
                close();
                edit(record);
              }}
            >
              Edit
            </Button>
            <Button
              permission="kategori"
              access="initiate"
              variant="danger"
              onClick={() => {
                close();
                remove(
                  row.id,
                  row.category_name,
                  "Kategori yang masih dipakai transaksi tidak dapat dihapus.",
                );
              }}
            >
              Hapus
            </Button>
          </div>
        </>
      ),
    });
  }
  return (
    <>
      <PageHeader
        title="Kategori"
        subtitle={`${account.name} · ${account.accountNumber}`}
      >
        <Button
          permission="kategori"
          access="initiate"
          variant="primary"
          onClick={() => edit()}
        >
          + Tambah kategori
        </Button>
        <Button onClick={resource.reload}>Muat ulang</Button>
      </PageHeader>
      <Panel
        title="Daftar kategori"
        className="category-list"
        actions={
          <span className="result-count" role="status">
            {filtered.length} kategori
          </span>
        }
      >
        <div className="toolbar">
          <input
            type="search"
            aria-label="Cari kategori"
            placeholder="Cari nama kategori…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div
            className="view-options"
            role="group"
            aria-label="Filter kategori"
          >
            {["Semua", "Pemasukan", "Pengeluaran"].map((label, i) => {
              const key = i ? String(i) : "";
              return (
                <Button
                  key={label}
                  aria-pressed={type === key}
                  onClick={() => setType(key)}
                >
                  {label}
                </Button>
              );
            })}
          </div>
        </div>
        {duplicates.length > 0 && (
          <Notice tone="warn">
            {duplicates.length} nama kategori dipakai lebih dari sekali:{" "}
            {duplicates.map(([name, count]) => `${name} ×${count}`).join(", ")}.
            Periksa arah kategori untuk membedakannya.
          </Notice>
        )}
        <Resource resource={resource}>
          <DataTable
            rows={filtered}
            empty={
              list.length
                ? "Tidak ada kategori yang cocok."
                : "Belum ada kategori di kantong ini."
            }
            columns={[
              {
                key: "category_name",
                label: "Kategori",
                render: (row) => (
                  <strong>
                    {row.category_name}{" "}
                    {counts.get(row.category_name) > 1
                      ? `(${counts.get(row.category_name)}×)`
                      : ""}
                  </strong>
                ),
              },
              {
                key: "category_type",
                label: "Arah",
                render: (row) => <Direction value={row.category_type} />,
              },
              {
                key: "akunKeuangan",
                label: "Kantong",
                render: (row) => row.akunKeuangan?.name || account.name,
              },
              {
                key: "createdDate",
                label: "Efektif",
                render: (row) =>
                  fmtDateTime(
                    row.createdDate || row.akunKeuangan?.revisionEffectiveFrom,
                  ),
              },
              {
                key: "actions",
                label: "Aksi",
                render: (row) => (
                  <div className="actions">
                    <Button onClick={() => detail(row)}>Detail</Button>
                    <Button
                      permission="kategori"
                      access="initiate"
                      onClick={() => edit(row)}
                    >
                      Edit
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        </Resource>
      </Panel>
    </>
  );
}
