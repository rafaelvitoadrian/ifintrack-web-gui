import { addDays, daysBetween, monthStart } from "./period.js";
import { categoryRows } from "./report.js";

const kinds = ["income", "expense"];
const value = (raw) => Number(raw || 0);

/**
 * What the home screen draws from GET /transaksikeuangan/overview:
 *  - `trend`: this month's running total for every day of the month, next to the
 *    average running total of the three months before it;
 *  - `week` / `month`: spending so far, the same days of the period before, and
 *    the categories.
 */
export function overviewModel(data) {
  const byDay = new Map(
    data.daily.map((row) => [
      row.date,
      { income: value(row.income), expense: value(row.expense) },
    ]),
  );
  const sum = (from, to, kind) =>
    daysBetween(from, to).reduce(
      (result, day) => result + (byDay.get(day)?.[kind] || 0),
      0,
    );
  const start = monthStart(data.date);
  const end = addDays(monthStart(data.date, 1), -1);
  const running = Object.fromEntries(kinds.map((kind) => [kind, [0, 0, 0, 0]]));
  const trend = daysBetween(start, end).map((date) => {
    const point = { date };
    const day = date.slice(8);
    for (const kind of kinds) {
      const totals = running[kind];
      for (const back of [0, 1, 2, 3])
        totals[back] +=
          byDay.get(`${monthStart(start, -back).slice(0, 8)}${day}`)?.[kind] ||
          0;
      point[kind] = date <= data.date ? totals[0] : null;
      point[`${kind}Average`] = (totals[1] + totals[2] + totals[3]) / 3;
    }
    return point;
  });
  // A longer month before this one ends after this month's last day.
  const last = trend.at(-1);
  for (const kind of kinds)
    last[`${kind}Average`] =
      sum(monthStart(start, -3), addDays(start, -1), kind) / 3;
  const now = trend.findLast((point) => point.date <= data.date);

  const compare = (period, before) => {
    const days = daysBetween(period.date_from, period.date_to).length - 1;
    // 31 March against February: stop at the end of the shorter month.
    const until = [
      addDays(before, days),
      addDays(period.date_from, -1),
    ].sort()[0];
    const spent = sum(period.date_from, period.date_to, "expense");
    const previous = sum(before, until, "expense");
    return {
      from: period.date_from,
      to: period.date_to,
      previousFrom: before,
      previousTo: until,
      expense: spent,
      previous,
      change: previous > 0 ? ((spent - previous) / previous) * 100 : null,
      categories: categoryRows(period.categories, 2),
    };
  };
  return {
    date: data.date,
    from: start,
    income: now.income,
    expense: now.expense,
    net: now.income - now.expense,
    average: { income: now.incomeAverage, expense: now.expenseAverage },
    trend,
    empty: trend.every(
      (point) =>
        !point.income &&
        !point.expense &&
        !point.incomeAverage &&
        !point.expenseAverage,
    ),
    week: compare(data.week, addDays(data.week.date_from, -7)),
    month: compare(data.month, monthStart(data.date, -1)),
  };
}
