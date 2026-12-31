import React from "react";
import { Details, Direction, KeyValues, visibleDataKey } from "./ui.jsx";
import { CFG } from "../services/config.js";
import { fmtDateTime, fmtMoney } from "../utils/format.js";

const labels = {
  name: "Nama",
  category_name: "Nama kategori",
  description: "Keterangan",
  externalreference: "Referensi eksternal",
  internalreference: "Referensi internal",
  accountNumber: "Nomor kantong",
  accountType: "Jenis kantong",
  transactionDate: "Tanggal transaksi",
  nominal: "Nominal",
  saldo: "Saldo",
  jenis: "Jenis transaksi",
  category: "Kategori",
  akunKeuangan: "Kantong",
  transfer: "Kantong pasangan",
  createdDate: "Tanggal dibuat",
  updatedDate: "Tanggal diperbarui",
  lastUpdateTime: "Terakhir diperbarui",
  requestedActivationDate: "Tanggal aktivasi yang diminta",
  workflowStatus: "Status alur kerja",
  revisionState: "Status revisi",
  revisionEffectiveFrom: "Mulai berlaku",
  revisionEffectiveTo: "Akhir berlaku",
  category_type: "Arah kategori",
  email: "Email",
  username: "Username",
  scheduled_time: "Waktu terjadwal",
  scheduleddatetime: "Waktu server",
  executiondatetime: "Waktu eksekusi",
  status: "Status",
  businessServiceName: "Business service",
  clientTime: "Waktu lokal",
  serverTime: "Waktu server",
  hasdependencies: "Memiliki dependensi",
  islocked: "Terkunci",
};
const labelFor = (key) =>
  labels[key] ||
  key
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/^./, (letter) => letter.toLocaleUpperCase("id-ID"));
const capitalizeFirst = (value) =>
  String(value).replace(
    /^(\s*)(\p{L})/u,
    (_, space, letter) => space + letter.toLocaleUpperCase("id-ID"),
  );

function formatValue(key, value) {
  if (value == null || value === "") return "";
  if (["saldo", "nominal"].includes(key))
    return <span className="money">{fmtMoney(value)}</span>;
  if (["jenis", "category_type"].includes(key))
    return <Direction value={value} />;
  if (typeof value === "boolean") return value ? "Ya" : "Tidak";
  if (
    /^(transactionDate|createdDate|updatedDate|lastUpdateTime|revisionEffectiveFrom|revisionEffectiveTo|requestedActivationDate)$/.test(
      key,
    )
  )
    return fmtDateTime(value);
  if (typeof value === "object")
    return (
      value.category_name ||
      value.name ||
      value.displayName ||
      value.accountNumber ||
      value.account?.name ||
      (CFG.development ? JSON.stringify(value) : "—")
    );
  if (["name", "category_name", "description"].includes(key))
    return capitalizeFirst(value);
  return String(value);
}

export function RecordDetails({ record = {}, hideIds = false }) {
  const title =
    record.name || record.category_name || record.email || "Detail data";
  const amount = record.nominal ?? record.saldo;
  const sections = [
    { title: "Informasi utama", entries: [] },
    { title: "Referensi & waktu", entries: [] },
    { title: "Informasi teknis", entries: [] },
  ];
  Object.entries(record || {}).forEach(([key, value]) => {
    if (
      !visibleDataKey(key) ||
      [
        "needsConfirmation",
        "pendingLedgerConfirmation",
        "valid",
        "xmlIdentifier",
      ].includes(key) ||
      key === "lifecycleEntity" ||
      (key === "ident" && record.id != null) ||
      (hideIds && /^(id|ident)/i.test(key)) ||
      /password|pwd|salt|token/i.test(key) ||
      [
        "name",
        "category_name",
        "description",
        "nominal",
        "saldo",
        "jenis",
      ].includes(key) ||
      value == null ||
      value === ""
    )
      return;
    const technical =
      /^(id|ident|revision|activation|lifecycle|lastUpdateUser)/i.test(key);
    if (technical && !CFG.development) return;
    const index = technical ? 2 : /reference|date|time/i.test(key) ? 1 : 0;
    sections[index].entries.push([labelFor(key), formatValue(key, value)]);
  });
  return (
    <div className="record-details stack">
      <section className="record-overview" aria-label="Ringkasan data">
        <div>
          <h3>{capitalizeFirst(title)}</h3>
          {record.description && <p>{capitalizeFirst(record.description)}</p>}
          {record.jenis != null && (
            <Direction value={record.jenis} transfer={record.transfer} />
          )}
        </div>
        {amount != null && (
          <div className="record-amount">
            <small>
              {record.nominal != null ? "Nominal transaksi" : "Saldo kantong"}
            </small>
            <strong
              className={`money ${Number(record.jenis) === 1 ? "positive" : Number(record.jenis) === 2 ? "negative" : ""}`}
            >
              {fmtMoney(amount)}
            </strong>
          </div>
        )}
      </section>
      {sections
        .filter((section) => section.entries.length)
        .map((section) => (
          <section className="record-section" key={section.title}>
            <h3>{section.title}</h3>
            <KeyValues entries={section.entries} />
          </section>
        ))}
      {!hideIds && <Details value={record} />}
    </div>
  );
}
