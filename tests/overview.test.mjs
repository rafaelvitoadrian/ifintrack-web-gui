import test from "node:test";
import assert from "node:assert/strict";
import { overviewModel } from "../src/utils/overview.js";
import {
  balanceHistory,
  localOverview,
  localReport,
  reportModel,
} from "../src/utils/report.js";
import { dateKey, periodOf, shiftPeriod } from "../src/utils/period.js";
import { pageLocally } from "../src/utils/transactions.js";

const categories = [
  { id: 1, category_name: "Gaji", category_type: 1 },
  { id: 2, category_name: "Belanja", category_type: 2 },
];
const transactions = [
  {
    id: 1,
    name: "Gaji",
    transactionDate: "2026-09-25T08:00:00",
    nominal: 900,
    jenis: 1,
    category: { id: 1 },
  },
  {
    id: 2,
    name: "Pasar",
    transactionDate: "2026-10-01T09:00:00",
    nominal: 40,
    jenis: 2,
    category: { id: 2 },
  },
  {
    id: 3,
    name: "Parkir",
    transactionDate: "2026-10-01T10:00:00",
    nominal: 5,
    jenis: 2,
    category: null,
  },
];
const spent = (date, nominal, id = 2) => ({
  transactionDate: `${date}T12:00:00`,
  nominal,
  jenis: 2,
  category: { id },
});
const home = (rows, date) =>
  overviewModel(localOverview(rows, categories, date));

test("the month's trend runs up to today next to the average of three months", () => {
  const model = home(
    [
      spent("2026-07-02", 30),
      spent("2026-08-31", 60),
      spent("2026-09-01", 90),
      spent("2026-10-01", 40),
      spent("2026-10-03", 5),
      spent("2026-10-09", 999),
      { ...spent("2026-10-02", 100), jenis: 1, category: { id: 1 } },
      { ...spent("2026-10-02", "NaN") },
      { ...spent("2026-10-02", 7), transactionDate: "invalid" },
    ],
    "2026-10-03",
  );
  assert.deepEqual([model.income, model.expense, model.net], [100, 45, 55]);
  assert.equal(model.trend.length, 31);
  assert.deepEqual(
    model.trend.slice(0, 4).map((row) => row.expense),
    [40, 40, 45, null],
  );
  // July's 2nd and September's 1st have passed by day 3, August's 31st has not.
  assert.equal(model.average.expense, 40);
  assert.equal(model.trend.at(-1).expenseAverage, 60);
  assert.equal(home([], "2026-10-03").empty, true);
});

test("the last day of a short month includes what longer months spent after it", () => {
  const model = home([spent("2026-01-31", 90)], "2026-02-10");
  assert.equal(model.trend.length, 28);
  assert.equal(model.trend.at(-1).expenseAverage, 30);
});

test("spending is compared with the same days of the week or month before", () => {
  // 1 October 2026 is a Thursday.
  const model = home(
    [
      spent("2026-10-01", 30),
      spent("2026-09-28", 20),
      spent("2026-09-24", 40),
      spent("2026-09-25", 999),
      spent("2026-09-01", 10, 3),
    ],
    "2026-10-01",
  );
  assert.deepEqual(
    [model.week.from, model.week.previousFrom, model.week.previousTo],
    ["2026-09-28", "2026-09-21", "2026-09-24"],
  );
  assert.deepEqual([model.week.expense, model.week.previous], [50, 40]);
  assert.equal(model.week.change, 25);
  assert.deepEqual([model.month.expense, model.month.previous], [30, 10]);
  assert.equal(home([spent("2026-10-01", 1)], "2026-10-01").week.change, null);
  assert.equal(home([], "2026-03-31").month.previousTo, "2026-02-28");
});

test("categories keep their identity and rank by amount", () => {
  const rows = [spent("2026-10-01", 10, 2), spent("2026-10-01", 30, 4)];
  const model = overviewModel(
    localOverview(
      rows,
      [...categories, { id: 4, category_name: "Belanja", category_type: 2 }],
      "2026-10-01",
    ),
  );
  assert.deepEqual(
    model.month.categories.map(({ id, name, share }) => [id, name, share]),
    [
      [4, "Belanja", 75],
      [2, "Belanja", 25],
    ],
  );
});

test("a report counts one period by category direction, with averages so far", () => {
  const range = { from: "2026-10-01", to: "2026-10-31" };
  const rows = [
    ...transactions,
    { ...spent("2026-10-02", 100), jenis: 1 }, // recorded against its category
  ];
  const model = reportModel(localReport(rows, categories, range), "2026-10-05");
  assert.deepEqual([model.income, model.expense, model.count], [0, 145, 3]);
  assert.equal(model.mismatched, 1);
  assert.equal(model.buckets.length, 31);
  assert.equal(model.average.expense, 29);
  assert.deepEqual(
    model.rows.expense.map((row) => [row.name, row.amount, row.count]),
    [
      ["Belanja", 140, 2],
      ["Tanpa kategori", 5, 1],
    ],
  );
  assert.equal(model.closing, null);
  const one = localReport(rows, categories, { ...range, category: 2 });
  assert.equal(one.expense, 140);
  const year = localReport(rows, categories, periodOf("year", "2026-10-05"));
  assert.equal(year.interval, "month");
  assert.equal(year.buckets[8].income, 900);
});

test("balances per month are counted back from the closing balance", () => {
  const data = localReport(transactions, categories, {
    from: "2026-08-01",
    to: "2026-10-31",
  });
  const model = reportModel(
    { ...data, opening_balance: 100, closing_balance: 955 },
    "2026-10-31",
  );
  assert.deepEqual(
    balanceHistory(model).map((row) => row.balance),
    [100, 1000, 955],
  );
  // A transfer changes the balance without being income or expense.
  const moved = reportModel(
    {
      ...data,
      closing_balance: 755,
      transfer_net: -200,
      buckets: data.buckets.map((row, index) => ({
        ...row,
        balance: [100, 800, 755][index],
      })),
    },
    "2026-10-31",
  );
  assert.equal(moved.transfers, -200);
  assert.deepEqual(
    balanceHistory(moved).map((row) => row.balance),
    [100, 800, 755],
  );
});

test("periods follow the calendar and step to their neighbours", () => {
  assert.equal(dateKey(new Date(2026, 9, 1, 0, 0)), "2026-10-01");
  const range = (unit, date) => {
    const { from, to } = periodOf(unit, date);
    return [from, to];
  };
  assert.deepEqual(range("week", "2026-10-04"), ["2026-09-28", "2026-10-04"]);
  assert.deepEqual(range("month", "2028-02-10"), ["2028-02-01", "2028-02-29"]);
  assert.deepEqual(range("quarter", "2026-11-30"), [
    "2026-10-01",
    "2026-12-31",
  ]);
  const back = shiftPeriod("month", "2026-03-31", -1);
  assert.equal(periodOf("month", back).from, "2026-02-01");
  assert.equal(
    periodOf("quarter", shiftPeriod("quarter", "2026-01-15", -1)).from,
    "2025-10-01",
  );
});

test("a server without pagination is filtered, ordered and paged in the browser", () => {
  const page = pageLocally(transactions, {
    jenis: "2",
    limit: 1,
    page: 2,
    sort_order: "desc",
  });
  assert.deepEqual(
    page.rows.map((row) => row.id),
    [2],
  );
  assert.deepEqual(
    [page.total, page.pages, page.income, page.expense],
    [2, 2, 0, 45],
  );
  assert.deepEqual(
    pageLocally(transactions, {
      search: "PASAR",
      date_from: "2026-10-01",
    }).rows.map((row) => row.id),
    [2],
  );
});
