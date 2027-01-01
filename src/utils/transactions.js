import { toApiDateTime } from "./format.js";
import { dateKey } from "./period.js";
/** Now for today, noon for another day, so that no time zone moves the date. */
export function entryDate(day, now = new Date()) {
  return day === dateKey(now) ? now : `${day}T12:00:00`;
}
export function transactionPayload(values, accountId, record) {
  if (!(Number(values.nominal) > 0))
    throw new Error("Nominal harus lebih besar dari 0.");
  const payload = {
    name: values.name.trim(),
    description: values.description?.trim() || null,
    jenis: Number(values.jenis),
    nominal: Number(values.nominal),
    transactionDate: toApiDateTime(values.transactionDate),
    idAkunKeuangan: Number(accountId),
    category: values.category_id ? { id: Number(values.category_id) } : null,
  };
  if (record) payload.id = record.id;
  else payload.externalreference = values.externalreference?.trim() || null;
  return payload;
}

/** Filter, order and page a full list the way the API does. */
export function pageLocally(rows, query = {}) {
  const { page = 1, limit = 50, search = "", jenis, sort_order } = query;
  const term = search.toLowerCase();
  const day = (row) => String(row.transactionDate || "").slice(0, 10);
  const matches = rows
    .filter(
      (row) =>
        (!jenis || String(row.jenis) === String(jenis)) &&
        (!query.category_id ||
          Number(row.category?.id) === Number(query.category_id)) &&
        (!query.date_from || (day(row) && day(row) >= query.date_from)) &&
        (!query.date_to || (day(row) && day(row) <= query.date_to)) &&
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
          .includes(term),
    )
    .sort(
      (a, b) =>
        (sort_order === "asc" ? 1 : -1) *
        (String(a.transactionDate || "").localeCompare(
          String(b.transactionDate || ""),
        ) || Number(a.id) - Number(b.id)),
    );
  const sum = (type) =>
    matches.reduce(
      (total, row) =>
        total + (Number(row.jenis) === type ? Number(row.nominal || 0) : 0),
      0,
    );
  return {
    rows: matches.slice((page - 1) * limit, page * limit),
    total: matches.length,
    pages: Math.ceil(matches.length / limit),
    income: sum(1),
    expense: sum(2),
  };
}
