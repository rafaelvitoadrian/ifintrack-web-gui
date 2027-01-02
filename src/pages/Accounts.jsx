import React, { useEffect, useRef, useState } from "react";
import { Icon } from "../components/Icon.jsx";
import { API } from "../services/api.js";
import { CFG } from "../services/config.js";
import { Payload } from "../utils/payload.js";
import { fmtDateTime, fmtMoney } from "../utils/format.js";
import { useDelete } from "../hooks/useDelete.js";
import { useTransfer } from "../hooks/useTransfer.js";
import { useApp } from "../store/AppProvider.jsx";
import {
  Button,
  CopyButton,
  Empty,
  PageHeader,
  Panel,
  RefreshButton,
  Resource,
  RowLink,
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
  const { accounts, account, selectAccount, go, refresh, notify, can, tabs } =
    useApp();
  const dialogs = useDialogs();
  const [query, setQuery] = useState("");
  const [onlyActive, setOnlyActive] = useState(false);
  const remove = useDelete("akun", "kantong", API.deleteAkun, refresh);
  const transfer = useTransfer();
  async function edit(row) {
    if (!can("akun", "initiate")) return;
    try {
      const record = row ? await API.freshAkun(row.id) : null;
      dialogs.form({
        permission: "akun",
        title: record
          ? `Edit kantong ${CFG.development ? `#${record.id}` : record.name}`
          : "Buat kantong",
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
                  label: "Nomor kantong",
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
            label: "Nama kantong",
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
                  label: "Jenis kantong",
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
          else {
            const created = await API.createAkun(values);
            const id = created.data?.id ?? created.data?.ident;
            // The first pocket is what every other page waits for.
            if (!accounts.data?.length && id) selectAccount(id);
          }
          refresh();
          notify("Kantong berhasil disimpan.");
        },
      });
    } catch (error) {
      notify(error, "danger");
    }
  }
  const opened = useRef(false);
  useEffect(() => {
    if (!tabs.active.params?.create || opened.current) return;
    opened.current = true;
    // Forget the request, so that reloading the page does not ask again.
    tabs.dispatch({ type: "account", id: tabs.active.akunId });
    edit();
  }, [tabs.active.params?.create]);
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
      title: `Detail kantong ${CFG.development ? `#${row.id}` : row.name}`,
      render: (close) => (
        <div className="stack">
          {warning && <p>{warning}</p>}
          <RecordDetails record={record} />
          <div className="actions">
            <CopyButton value={record.accountNumber}>Salin nomor</CopyButton>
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
            <Button
              permission="akun"
              access="initiate"
              variant="danger"
              onClick={() => {
                close();
                remove(
                  record.id,
                  record.name,
                  "Hapus dulu transaksi dan kategorinya. Kantong yang masih berisi data tidak dapat dihapus.",
                );
              }}
            >
              Hapus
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
  const total = (accounts.data || []).reduce(
    (sum, row) => sum + Number(row.saldo || 0),
    0,
  );
  return (
    <>
      <PageHeader
        title="Kantong"
        subtitle="Pilih kantong untuk melihat atau mencatat transaksi."
      >
        <Button
          permission="akun"
          access="initiate"
          variant="primary"
          icon="plus"
          onClick={() => edit()}
        >
          Buat kantong
        </Button>
        {transfer && (
          <Button icon="integrasi" onClick={transfer}>
            Transfer
          </Button>
        )}
        <RefreshButton onClick={refresh} />
      </PageHeader>
      {accounts.data?.length > 0 && (
        <div className="wallet-total">
          <div>
            <span>Total saldo semua kantong</span>
            <strong>{fmtMoney(total)}</strong>
          </div>
          {account && (
            <div>
              <span>Kantong aktif</span>
              <strong>{account.name}</strong>
              <span>{account.accountNumber}</span>
            </div>
          )}
        </div>
      )}
      <Panel
        className="wallet-list"
        title="Kantong saya"
        actions={
          <span className="result-count" role="status">
            {accounts.data && `${rows.length} kantong`}
          </span>
        }
      >
        <div className="toolbar">
          <input
            aria-label="Cari kantong"
            type="search"
            placeholder="Cari nama atau nomor kantong…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <label className="check">
            <input
              type="checkbox"
              checked={onlyActive}
              onChange={(event) => setOnlyActive(event.target.checked)}
            />
            Hanya kantong aktif
          </label>
        </div>
        <Resource resource={accounts}>
          {!rows.length && (
            <Empty>
              {accounts.data?.length
                ? "Tidak ada kantong yang cocok."
                : "Belum ada kantong. Buat satu untuk mulai mencatat transaksi."}
            </Empty>
          )}
          <ul className="account-list">
            {rows.map((row) => {
              const active = Number(row.id) === Number(account?.id);
              return (
                <li key={row.id}>
                  <div className="entry-title">
                    <span className="entry-symbol">
                      <Icon name="akun" />
                    </span>
                    <div>
                      <h3>
                        <RowLink onClick={() => detail(row)}>
                          {row.name}
                        </RowLink>{" "}
                        {active && <span className="active-wallet">Aktif</span>}
                      </h3>
                      <span>{row.accountNumber}</span>
                      {row.description && <p>{row.description}</p>}
                      {CFG.development && (
                        <small>
                          ID {row.id} · Pemilik {row.idUser || "—"}
                        </small>
                      )}
                    </div>
                  </div>
                  <div className="effective">
                    {API.effectiveDate(row) && (
                      <>
                        Efektif <br />
                        {fmtDateTime(API.effectiveDate(row))}
                      </>
                    )}
                  </div>
                  <strong className="account-amount">
                    {fmtMoney(row.saldo)}
                  </strong>
                  <div className="record-actions">
                    <Button
                      variant="quiet"
                      className="row-extra"
                      onClick={() => detail(row)}
                    >
                      Detail
                    </Button>
                    <Button
                      variant="quiet"
                      className="row-extra"
                      permission="akun"
                      access="initiate"
                      onClick={() => edit(row)}
                    >
                      Edit
                    </Button>
                    {!active && (
                      <Button onClick={() => selectAccount(row.id)}>
                        Pakai
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Resource>
      </Panel>
    </>
  );
}
