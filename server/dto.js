"use strict";
const first = (...values) =>
  values.find((value) => value !== null && value !== undefined);

function put(record, key, value) {
  if (value !== undefined) record[key] = value;
}

function normalizeId(record, ...values) {
  put(record, "id", first(...values));
}

function normalizeDate(record, key, ...values) {
  put(record, key, first(...values));
}

function normalizeAccountDto(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const lifecycle = value.lifecycleEntity || value.lifecycle || {};
  const activation = lifecycle.activationType || {};
  const record = { ...value };

  normalizeId(
    record,
    value.id,
    value.ident,
    value.identAkunKeuangan,
    lifecycle.identEntity,
  );
  put(record, "name", first(value.name, value.accountName, value.namaAkun));
  put(
    record,
    "accountNumber",
    first(value.accountNumber, value.account_number, value.nomorRekening),
  );
  put(record, "saldo", first(value.saldo, value.balance, value.currentBalance));
  put(
    record,
    "identRevision",
    first(value.identRevision, lifecycle.identRevision),
  );
  put(
    record,
    "identActivationType",
    first(
      value.identActivationType,
      activation.identActivationType,
      activation.id,
      activation.ident,
    ),
  );
  normalizeDate(
    record,
    "createdDate",
    value.createdDate,
    value.createdAt,
    lifecycle.revisionEffectiveFrom,
    lifecycle.lastUpdateTime,
  );
  normalizeDate(
    record,
    "updatedDate",
    value.updatedDate,
    value.updatedAt,
    lifecycle.lastUpdateTime,
  );
  for (const key of ['identMaster','identRevision','revisionEffectiveFrom','revisionEffectiveTo','requestedActivationDate','lastUpdateUser','lastUpdateTime','revisionState','workflowStatus']) {
    if (record[key] === undefined && lifecycle[key] !== undefined) record[key] = lifecycle[key];
  }
  return record;
}

function normalizeCategoryDto(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = { ...value };
  normalizeId(
    record,
    value.id,
    value.ident,
    value.identCategory,
    value.categoryId,
  );
  put(
    record,
    "category_name",
    first(
      value.category_name,
      value.categoryName,
      value.name,
      value.namaKategori,
    ),
  );
  put(
    record,
    "category_type",
    first(value.category_type, value.categoryType, value.direction, value.type),
  );
  const account = first(value.akunKeuangan, value.account, value.accountDto);
  if (account && typeof account === "object")
    record.akunKeuangan = normalizeAccountDto(account);
  normalizeDate(record, "createdDate", value.createdDate, value.createdAt);
  normalizeDate(record, "updatedDate", value.updatedDate, value.updatedAt);
  return record;
}

function normalizeDirection(value) {
  if (typeof value !== "string") return value;
  const normalized = value.trim().toUpperCase();
  if (["CREDIT", "INCOME", "PEMASUKAN"].includes(normalized)) return 1;
  if (["DEBIT", "EXPENSE", "PENGELUARAN"].includes(normalized)) return 2;
  return value;
}

function normalizeTransactionDto(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = { ...value };
  normalizeId(
    record,
    value.id,
    value.ident,
    value.identTransaksi,
    value.transactionId,
  );
  put(
    record,
    "name",
    first(
      value.name,
      value.transactionName,
      value.transaksiName,
      value.namaTransaksi,
    ),
  );
  put(
    record,
    "nominal",
    first(value.nominal, value.amount, value.transactionAmount, value.value),
  );
  put(
    record,
    "jenis",
    normalizeDirection(
      first(value.jenis, value.transactionType, value.direction, value.type),
    ),
  );
  normalizeDate(
    record,
    "transactionDate",
    value.transactionDate,
    value.transactionAt,
    value.transactedAt,
    value.date,
  );
  put(
    record,
    "idAkunKeuangan",
    first(value.idAkunKeuangan, value.accountId, value.akunKeuanganId),
  );
  const category = first(value.category, value.kategori, value.categoryDto);
  const categoryId = first(
    value.categoryId,
    value.idCategory,
    value.idKategori,
    value.identCategory,
  );
  if (category && typeof category === "object")
    record.category = normalizeCategoryDto(category);
  else if (categoryId !== undefined) {
    record.category = normalizeCategoryDto({
      id: categoryId,
      category_name: first(value.categoryName, value.namaKategori),
      category_type: first(value.categoryType, value.jenisKategori),
    });
  }
  normalizeDate(record, "createdDate", value.createdDate, value.createdAt);
  normalizeDate(record, "updatedDate", value.updatedDate, value.updatedAt);
  return record;
}

function dtoRows(value) {
  if (Array.isArray(value)) return value.filter(Boolean);
  if (!value || typeof value !== 'object') return [];
  for (const key of ['data', 'rows', 'records', 'content', 'items', 'result']) {
    if (Array.isArray(value[key])) return value[key].filter(Boolean);
    if (value[key] && typeof value[key] === 'object') return dtoRows(value[key]);
  }
  return [];
}
module.exports = {normalizeAccountDto, normalizeCategoryDto, normalizeTransactionDto, dtoRows};
