import { fmtDate } from "./format.js";
function dateOnly(value) {
  if (!value) return "";
  const date = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
}

function periodText(from, to, model) {
  const day = (value) => value && fmtDate(`${dateOnly(value)}T12:00:00`);
  if (from || to)
    return `Periode laporan: ${day(from) || "awal data"} – ${day(to) || "hari ini"}`;
  return `Seluruh periode transaksi: ${day(model.firstDate) || "—"} – ${day(model.lastDate) || "—"}`;
}

function summarize(account, transactions, categories, range = {}) {
  const categoriesById = new Map(categories.map((c) => [Number(c.id), c]));
  const categoryNames = new Map(
    categories.map((c) => [Number(c.id), c.category_name || "Tanpa kategori"]),
  );
  const byCategory = { income: new Map(), expense: new Map() };
  let categoryTypeMismatches = 0;
  const byMonth = new Map();
  let income = 0,
    expense = 0;
  let firstDate = null,
    lastDate = null;

  transactions.forEach((t) => {
    const amount = Number(t.nominal || 0);
    const type = Number(t.jenis);
    if (!Number.isFinite(amount) || (type !== 1 && type !== 2)) return;
    const date = String(t.transactionDate || "").slice(0, 10);
    const month =
      date.length >= 7 ? date.slice(0, 7) : "Tanggal tidak tersedia";
    monthlyCount(byMonth, month);
    if (date) {
      if (!firstDate || date < firstDate) firstDate = date;
      if (!lastDate || date > lastDate) lastDate = date;
    }
    const monthly = byMonth.get(month);
    const id = Number(t.category && t.category.id);
    const category = categoriesById.get(id) || t.category || null;
    const rawCategoryType = category && category.category_type;
    const categoryType =
      rawCategoryType === null ||
      rawCategoryType === undefined ||
      rawCategoryType === ""
        ? null
        : Number(rawCategoryType);
    const effectiveType =
      categoryType === 1 || categoryType === 2 ? categoryType : type;
    if ((categoryType === 1 || categoryType === 2) && categoryType !== type)
      categoryTypeMismatches++;

    if (effectiveType === 1) {
      income += amount;
      monthly.income += amount;
    } else {
      expense += amount;
      monthly.expense += amount;
    }
    const name =
      categoryNames.get(id) ||
      (category && category.category_name) ||
      "Tanpa kategori";
    const kind = effectiveType === 1 ? "income" : "expense";
    const key =
      Number.isFinite(id) && id ? String(id) : `uncategorized:${kind}`;
    const entry = byCategory[kind].get(key) || {
      id: Number.isFinite(id) && id ? id : null,
      name,
      type: kind,
      categoryType:
        categoryType === 1 || categoryType === 2 ? categoryType : effectiveType,
      unclassified: categoryType !== 1 && categoryType !== 2,
      amount: 0,
      count: 0,
    };
    entry.amount += amount;
    entry.count++;
    entry.categoryType =
      categoryType === 1 || categoryType === 2 ? categoryType : effectiveType;
    entry.unclassified =
      entry.unclassified || (categoryType !== 1 && categoryType !== 2);
    byCategory[kind].set(key, entry);
    byMonth.set(month, monthly);
  });

  const incomeCategoryRows = Array.from(byCategory.income.values()).sort(
    (a, b) => b.amount - a.amount,
  );
  const expenseCategoryRows = Array.from(byCategory.expense.values()).sort(
    (a, b) => b.amount - a.amount,
  );
  incomeCategoryRows.forEach((row) => {
    row.share = income ? (row.amount / income) * 100 : 0;
  });
  expenseCategoryRows.forEach((row) => {
    row.share = expense ? (row.amount / expense) * 100 : 0;
  });
  const months = Array.from(byMonth.values())
    .filter((m) => m.month !== "Tanggal tidak tersedia")
    .sort((a, b) => a.month.localeCompare(b.month));
  const hasExplicitRange = Boolean(range.from && range.to);
  const spanStart = hasExplicitRange ? range.from : firstDate;
  const spanEnd = hasExplicitRange ? range.to : lastDate;
  const monthSpan =
    spanStart && spanEnd
      ? (Number(spanEnd.slice(0, 4)) - Number(spanStart.slice(0, 4))) * 12 +
        Number(spanEnd.slice(5, 7)) -
        Number(spanStart.slice(5, 7)) +
        1
      : 0;
  return {
    account,
    transactions,
    income,
    expense,
    net: income - expense,
    firstDate,
    lastDate,
    categoryRows: expenseCategoryRows,
    incomeCategoryRows,
    expenseCategoryRows,
    categoryTypeMismatches,
    months,
    avgMonthlyExpense: monthSpan ? expense / monthSpan : 0,
  };
}

function monthlyCount(byMonth, month) {
  const current = byMonth.get(month) || {
    month,
    income: 0,
    expense: 0,
    count: 0,
  };
  current.count++;
  byMonth.set(month, current);
}

function effectiveCategoryType(transaction, categoriesById) {
  const categoryId = Number(transaction.category && transaction.category.id);
  const category =
    categoriesById.get(categoryId) || transaction.category || null;
  const rawType = category && category.category_type;
  const categoryType =
    rawType === null || rawType === undefined || rawType === ""
      ? null
      : Number(rawType);
  return categoryType === 1 || categoryType === 2
    ? categoryType
    : Number(transaction.jenis);
}

/** The same model as `summarize`, from totals the server has already counted. */
function reportModel(account, data, months = data.buckets, range = {}) {
  const value = (raw) => Number(raw || 0);
  const income = value(data.income);
  const expense = value(data.expense);
  const rows = (type) =>
    data.categories
      .filter((row) => Number(row.category_type) === type)
      .map((row) => {
        const total = type === 1 ? income : expense;
        return {
          id: row.category_id,
          name: row.category_name || "Tanpa kategori",
          type: type === 1 ? "income" : "expense",
          unclassified: row.category_id == null,
          amount: value(row.amount),
          count: value(row.count),
          share: total ? (value(row.amount) / total) * 100 : 0,
        };
      });
  const byMonth = new Map();
  for (const bucket of months) {
    const month = bucket.date.slice(0, 7);
    const entry = byMonth.get(month) || { month, income: 0, expense: 0 };
    entry.income += value(bucket.income);
    entry.expense += value(bucket.expense);
    byMonth.set(month, entry);
  }
  const start = range.from || data.date_from;
  const end = range.to || data.date_to;
  const part = (date, from, to) => Number(date.slice(from, to));
  const span =
    start && end
      ? (part(end, 0, 4) - part(start, 0, 4)) * 12 +
        part(end, 5, 7) -
        part(start, 5, 7) +
        1
      : 0;
  return {
    account,
    income,
    expense,
    net: value(data.net),
    count: value(data.count),
    firstDate: data.date_from,
    lastDate: data.date_to,
    incomeCategoryRows: rows(1),
    expenseCategoryRows: rows(2),
    categoryTypeMismatches: value(data.mismatched),
    months: [...byMonth.values()],
    avgMonthlyExpense: span ? expense / span : 0,
  };
}

/** First day of the twelve months that end at `day`. */
function lastYearFrom(day) {
  const date = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 12, 1));
  return date.toISOString().slice(0, 10);
}

export {
  dateOnly,
  periodText,
  summarize,
  effectiveCategoryType,
  reportModel,
  lastYearFrom,
};
