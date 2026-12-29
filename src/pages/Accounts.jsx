import React, { useState } from "react";
import { API } from "../services/api.js";
import { CFG } from "../services/config.js";
import { Payload } from "../utils/payload.js";
import { fmtDateTime, fmtMoney } from "../utils/format.js";
import { useApp } from "../store/AppProvider.jsx";
import {
  Button,
  CopyButton,
  DataTable,
  PageHeader,
  Panel,
  Resource,
  useDialogs,
} from "../components/ui.jsx";
import { RecordDetails } from "../components/RecordDetails.jsx";

export const activationField = (value) => ({
  name: "activationType",
  label: "Status aktivasi",
  type: "select",
  value: value || 1,
  options: Payload.ACTIVATION_TYPES,
});
export default function Accounts() {
  const { accounts, account, selectAccount, go, refresh, notify, can } =
    useApp();
  const dialogs = useDialogs();
  const [query, setQuery] = useState("");
  const [onlyActive, setOnlyActive] = useState(false);
  async function edit(row) {
    if (!can("akun", "initiate")) return;
    try {
      const record = row ? await API.freshAkun(row.id) : null;
      dialogs.form({
        permission: "akun",
        title: record
          ? `Edit akun ${CFG.development ? `#${record.id}` : record.name}`
          : "Buat Akun Keuangan",
        note: CFG.development
          ? record
            ? CFG.notes.akunUpdateNote
            : CFG.notes.akunCreateNote
          : null,
        fields: [
          ...(record && CFG.development
            ? [
                {
                  name: "accountNumber",
                  label: "No. rekening",
                  type: "static",
                  value: record.accountNumber,
                },
                {
                  name: "revision",
                  label: "Master / revisi",
                  type: "static",
                  value: `#${record.id} → ${record.identRevision ?? "—"}`,
                },
              ]
            : []),
          {
            name: "name",
            label: "Nama akun",
            required: true,
            value: record?.name || "",
          },
          {
            name: "description",
            label: "Keterangan",
            type: "textarea",
            value: record?.description || "",
          },
          ...(!record
            ? [
                {
                  name: "accountType",
                  label: "Jenis rekening",
                  type: "number",
                  required: true,
                  value: 1,
                  min: 0,
                  step: 1,
                },
              ]
            : []),
          activationField(record?.identActivationType),
          {
            name: "saldo",
            label: "Saldo",
            type: "static",
            value: record ? fmtMoney(record.saldo) : "Rp 0 (ditetapkan server)",
          },
          ...(!record
            ? [
                {
                  name: "owner",
                  label: "Pemilik",
                  type: "static",
                  value: "User yang sedang login",
                },
              ]
            : []),
        ],
        onSubmit: async (values) => {
          if (record) await API.updateAkun(record, values);
          else await API.createAkun(values);
          refresh();
          notify("Akun berhasil disimpan.");
        },
      });
    } catch (error) {
      notify(error.message, "danger");
    }
  }
  async function detail(row) {
    let record = row;
    let warning = "";
    try {
      const fresh = await API.getAkun(row.id);
      if (fresh) record = fresh;
      else warning = "Data detail tidak ditemukan; menampilkan data daftar.";
    } catch {
      warning = "Detail gagal dimuat; menampilkan data daftar.";
    }
    dialogs.open({
      title: `Detail akun ${CFG.development ? `#${row.id}` : row.name}`,
      render: (close) => (
        <div className="stack">
          {warning && <p>{warning}</p>}
          <RecordDetails record={record} />
          <div className="actions">
            <CopyButton value={record.accountNumber}>
              Salin no. rekening
            </CopyButton>
            <Button
              permission="transaksi"
              onClick={() => {
                close();
                selectAccount(record.id);
                go("transaksi");
              }}
            >
              Buka transaksi
            </Button>
            <Button
              permission="akun"
              access="initiate"
              onClick={() => {
                close();
                edit(record);
              }}
            >
              Edit
            </Button>
          </div>
        </div>
      ),
    });
  }
  const rows = (accounts.data || []).filter(
    (row) =>
      (!onlyActive || Number(row.id) === Number(account?.id)) &&
      [row.name, row.accountNumber, row.id, row.description]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <>
      <PageHeader
        title="Akun Keuangan"
        subtitle="Pilih rekening dan kelola identitas akun Anda."
      >
        <Button
          permission="akun"
          access="initiate"
          variant="primary"
          onClick={() => edit()}
        >
          + Buat akun
        </Button>
        <Button onClick={refresh}>Muat ulang</Button>
      </PageHeader>
      <Panel title={`${rows.length} rekening`}>
        <div className="toolbar">
          <input
            aria-label="Cari akun"
            type="search"
            placeholder="Cari nama, rekening, ID…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <label className="check">
            <input
              type="checkbox"
              checked={onlyActive}
              onChange={(event) => setOnlyActive(event.target.checked)}
            />
            Hanya akun aktif
          </label>
        </div>
        <Resource resource={accounts}>
          <DataTable
            rows={rows}
            columns={[
              { key: "id", label: "ID" },
              { key: "accountNumber", label: "No. rekening" },
              {
                key: "name",
                label: "Nama",
                render: (row) => (
                  <strong>
                    {row.name}
                    {Number(row.id) === Number(account?.id) ? " · AKTIF" : ""}
                  </strong>
                ),
              },
              { key: "description", label: "Deskripsi" },
              { key: "idUser", label: "Pemilik" },
              {
                key: "saldo",
                label: "Saldo",
                numeric: true,
                render: (row) => (
                  <span className="money">{fmtMoney(row.saldo)}</span>
                ),
              },
              {
                key: "createdDate",
                label: "Efektif",
                render: (row) => fmtDateTime(API.effectiveDate(row)),
              },
              {
                key: "actions",
                label: "Aksi",
                render: (row) => (
                  <div className="actions">
                    <Button onClick={() => selectAccount(row.id)}>Pakai</Button>
                    <Button onClick={() => detail(row)}>Detail</Button>
                    <Button
                      permission="akun"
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
