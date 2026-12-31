import {
  addDays,
  daysBetween,
  monthStart,
  monthText,
  dayText,
} from "./period.js";

const value = (raw) => Number(raw || 0);

/** A valid category type decides the direction, otherwise the transaction does. */
export function effectiveCategoryType(transaction, categoriesById) {
  const category =
    categoriesById.get(Number(transaction.category?.id)) ||
    transaction.category;
  const type = Number(category?.category_type);
  return type === 1 || type === 2 ? type : Number(transaction.jenis);
}

/** Usable rows in the form both reports count: day, direction, amount, category. */
function entries(rows, categories) {
  const byId = new Map(categories.map((row) => [Number(row.id), row]));
  return rows.flatMap((row) => {
    const type = Number(row.jenis);
    const amount = Number(row.nominal);
    if (![1, 2].includes(type) || !Number.isFinite(amount)) return [];
    const id = Number(row.category?.id) || null;
    const day = String(row.transactionDate || "").slice(0, 10);
    const direction = effectiveCategoryType(row, byId);
    return {
      day: /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "",
      amount,
      direction,
      mismatched: direction !== type,
      id,
      name: byId.get(id)?.category_name || row.category?.category_name || null,
    };
  });
}
const total = (rows, direction) =>
  rows.reduce(
    (sum, row) => sum + (row.direction === direction ? row.amount : 0),
    0,
  );
function categoryTotals(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.direction}:${row.id}`;
    const group = groups.get(key) || {
      category_id: row.id,
      category_name: row.name,
      category_type: row.direction,
      amount: 0,
      count: 0,
    };
    group.amount += row.amount;
    group.count++;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.amount - a.amount);
}
/** Chart points with the server's rule: days up to 31, months up to 120, years. */
function chartPoints(from, to) {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  if (days <= 31) return ["day", daysBetween(from, to)];
  const span = (+to.slice(0, 4) - +from.slice(0, 4)) * 12;
  const months = span + +to.slice(5, 7) - +from.slice(5, 7) + 1;
  if (months <= 120)
    return [
      "month",
      Array.from({ length: months }, (_, index) => monthStart(from, index)),
    ];
  return [
    "year",
    Array.from(
      { length: span / 12 + 1 },
      (_, index) => `${+from.slice(0, 4) + index}-01-01`,
    ),
  ];
}
const prefix = { day: 10, month: 7, year: 4 };

/** The answer of GET /transaksikeuangan/report, for servers without it. */
export function localReport(rows, categories, { from, to, category } = {}) {
  const chosen = entries(rows, categories).filter(
    (row) =>
      (!from || (row.day && row.day >= from)) &&
      (!to || (row.day && row.day <= to)) &&
      (!category || row.id === Number(category)),
  );
  const days = chosen.flatMap((row) => row.day || []).sort();
  const start = from || days[0] || null;
  const end = to || days.at(-1) || null;
  const [interval, dates] = start && end ? chartPoints(start, end) : [null, []];
  const income = total(chosen, 1);
  const expense = total(chosen, 2);
  return {
    date_from: start,
    date_to: end,
    count: chosen.length,
    income,
    expense,
    net: income - expense,
    categories: categoryTotals(chosen),
    interval,
    buckets: dates.map((date) => {
      const part = chosen.filter((row) =>
        row.day.startsWith(date.slice(0, prefix[interval])),
      );
      return { date, income: total(part, 1), expense: total(part, 2) };
    }),
    mismatched: chosen.filter((row) => row.mismatched).length,
  };
}

/** The answer of GET /transaksikeuangan/overview, for servers without it. */
export function localOverview(rows, categories, date) {
  const all = entries(rows, categories);
  const week = addDays(
    date,
    -((new Date(`${date}T12:00:00`).getDay() + 6) % 7),
  );
  const period = (from) => ({
    date_from: from,
    date_to: date,
    categories: categoryTotals(
      all.filter((row) => row.day >= from && row.day <= date),
    ),
  });
  const sums = new Map();
  for (const row of all) {
    const day = sums.get(row.day) || { income: 0, expense: 0 };
    day[row.direction === 1 ? "income" : "expense"] += row.amount;
    sums.set(row.day, day);
  }
  return {
    date,
    daily: daysBetween(monthStart(date, -3), date).map((day) => ({
      income: 0,
      expense: 0,
      ...sums.get(day),
      date: day,
    })),
    week: period(week),
    month: period(monthStart(date)),
  };
}

/** Category rows of one direction with their share of its total. */
export function categoryRows(categories, type) {
  const rows = categories.filter((row) => Number(row.category_type) === type);
  const sum = rows.reduce((result, row) => result + value(row.amount), 0);
  return rows.map((row) => ({
    id: row.category_id ?? null,
    name: row.category_name || "Tanpa kategori",
    amount: value(row.amount),
    count: value(row.count),
    share: sum ? (value(row.amount) / sum) * 100 : 0,
  }));
}

const names = {
  day: (date) => dayText(date),
  month: (date) => monthText(date, "short"),
  year: (date) => date.slice(0, 4),
};
const units = { day: "hari", month: "bulan", year: "tahun" };

/** What the report screens draw. Averages only count periods that have begun. */
export function reportModel(data, today) {
  const buckets = data.buckets.map((row) => ({
    date: row.date,
    label: names[data.interval](row.date),
    income: value(row.income),
    expense: value(row.expense),
    net: value(row.income) - value(row.expense),
    balance: row.balance ?? null,
  }));
  const begun = Math.max(1, buckets.filter((row) => row.date <= today).length);
  const income = value(data.income);
  const expense = value(data.expense);
  return {
    from: data.date_from,
    to: data.date_to,
    income,
    expense,
    net: value(data.net),
    opening: data.opening_balance ?? null,
    closing: data.closing_balance ?? null,
    transfers: value(data.transfer_net),
    count: value(data.count),
    mismatched: value(data.mismatched),
    rows: {
      income: categoryRows(data.categories, 1),
      expense: categoryRows(data.categories, 2),
    },
    buckets,
    average: { income: income / begun, expense: expense / begun },
    averageUnit: units[data.interval] || "hari",
  };
}

/**
 * Balance at the end of every bucket. Servers that do not send it have no
 * transfers either, so there it is counted back from the closing balance.
 */
export function balanceHistory(model) {
  let balance = value(model.closing);
  return [...model.buckets]
    .reverse()
    .map((row) => {
      const point = { ...row, balance: value(row.balance ?? balance) };
      balance -= row.net;
      return point;
    })
    .reverse();
}
