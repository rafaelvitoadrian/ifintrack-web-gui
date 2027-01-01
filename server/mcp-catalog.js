"use strict";
const text = { type: "string", minLength: 1, maxLength: 120 };
const description = { type: "string", maxLength: 2000 };
const id = { type: "integer", minimum: 1 };
const type = {
  type: "integer",
  enum: [1, 2],
  description: "1=CREDIT/pemasukan, 2=DEBIT/pengeluaran",
};
const date = {
  type: "string",
  description:
    "Waktu lokal pengguna YYYY-MM-DDTHH:mm:ss; jangan menebak tanggal yang ambigu.",
};
const transaction = {
  name: text,
  description,
  amount: { type: "number", exclusiveMinimum: 0 },
  type,
  date,
  categoryId: { anyOf: [id, { type: "null" }] },
};
const definitions = [
  [
    "create_account",
    "Buat akun keuangan",
    "Buat rekening keuangan (bukan user login). accountType default 1 hanya bila pengguna tidak menentukan jenis; saldo selalu 0. Jika keterangan tidak diberikan, gunakan: Akun keuangan dibuat melalui MCP.",
    {
      name: text,
      description,
      accountType: { type: "integer", minimum: 0, maximum: 999 },
    },
    ["name", "accountType"],
  ],
  [
    "update_account",
    "Edit akun keuangan",
    "Ubah nama/keterangan rekening yang sudah ada. Jangan ubah saldo, nomor rekening atau pemilik.",
    { accountId: id, name: text, description },
    ["accountId"],
  ],
  [
    "create_category",
    "Buat kategori",
    "Buat kategori pada satu rekening milik pengguna.",
    { accountId: id, name: text, type },
    ["accountId", "name", "type"],
  ],
  [
    "update_category",
    "Edit kategori",
    "Ubah nama kategori. Rekening dan arah kategori tidak bisa diubah.",
    { accountId: id, categoryId: id, name: text },
    ["accountId", "categoryId", "name"],
  ],
  [
    "create_transaction",
    "Buat transaksi",
    "Catat transaksi pada rekening milik pengguna. Kategori harus berasal dari rekening dan arah yang sama.",
    {
      accountId: id,
      ...transaction,
      externalReference: { type: "string", maxLength: 200 },
    },
    ["accountId", "name", "amount", "type", "date"],
  ],
  [
    "update_transaction",
    "Edit transaksi",
    "Ubah transaksi yang sudah ada dengan data terbaru. Gunakan transactionId dari konteks, atau matchName (nama lama persis) dan opsional matchDate YYYY-MM-DD bila belum ada ID di sampel. Pencarian harus unik. Referensi internal/eksternal tidak bisa diubah.",
    {
      accountId: id,
      transactionId: id,
      matchName: text,
      matchDate: { type: "string", maxLength: 10 },
      ...transaction,
    },
    ["accountId"],
  ],
];
const tools = definitions.map(
  ([name, title, description, properties, required]) => ({
    name,
    title,
    description,
    inputSchema: {
      type: "object",
      properties,
      required,
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: name.startsWith("update_"),
      idempotentHint: false,
      openWorldHint: false,
    },
  }),
);
const readTools = [
  {
    name: "get_context",
    title: "Baca rekening dan kategori",
    description:
      "Baca rekening milik sesi login dan kategorinya. Tidak menulis data.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "prepare_action",
    title: "Siapkan ringkasan persetujuan",
    description:
      "Validasi usulan dan baca data terbaru untuk preview; tidak menulis. Host wajib meminta approval sebelum memanggil tool tulis.",
    inputSchema: {
      type: "object",
      properties: {
        tool: { type: "string", enum: tools.map((t) => t.name) },
        arguments: { type: "object" },
      },
      required: ["tool", "arguments"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];
module.exports = { tools, readTools };
