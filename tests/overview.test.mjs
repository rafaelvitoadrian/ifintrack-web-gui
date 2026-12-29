import test from "node:test";
import assert from "node:assert/strict";
import {
  buildOverview,
  dateKey,
  dayKeys,
  reportOverview,
} from "../src/utils/overview.js";
import { lastYearFrom, reportModel, summarize } from "../src/utils/report.js";
import { pageLocally } from "../src/utils/transactions.js";

test("a seven-day window is inclusive across months and follows transaction direction", () => {
  const model = buildOverview(
    [
      { id: 1, transactionDate: "2026-09-24T23:59:59", nominal: 999, jenis: 2 },
      {
        id: 2,
        transactionDate: "2026-09-25T00:00:00",
        nominal: 100,
        jenis: 1,
        category: { id: 1, category_type: 2 },
      },
      {
        id: 3,
        transactionDate: "2026-10-01T23:59:59",
        nominal: 40,
        jenis: 2,
        category: { id: 2 },
      },
      { id: 4, transactionDate: "2026-10-02T00:00:00", nominal: 999, jenis: 2 },
      { id: 5, transactionDate: "invalid", nominal: 100, jenis: 1 },
    ],
    [
      { id: 1, category_name: "Gaji" },
      { id: 2, category_name: "Belanja" },
    ],
    "2026-10-01",
    7,
  );
  assert.equal(model.from, "2026-09-25");
  assert.equal(model.daily.length, 7);
  assert.equal(model.income, 100);
  assert.equal(model.expense, 40);
  assert.equal(model.net, 60);
  assert.equal(model.daily[0].income, 100);
  assert.equal(model.daily.at(-1).expense, 40);
  assert.equal(model.categories[0].name, "Belanja");
  assert.deepEqual(
    model.recent.map((row) => row.id),
    [3, 2],
  );
});

test("empty periods keep a complete date axis and duplicate category names stay distinct", () => {
  assert.equal(dateKey(new Date(2026, 9, 1, 0, 0)), "2026-10-01");
  const empty = buildOverview([], [], "2026-03-01", 7);
  assert.equal(empty.from, "2026-02-23");
  assert.equal(empty.net, 0);
  assert.equal(empty.daily.length, 7);
  const model = buildOverview(
    [
      {
        transactionDate: "2026-10-01",
        jenis: 2,
        nominal: 10,
        category: { id: 1 },
      },
      {
        transactionDate: "2026-10-01",
        jenis: 2,
        nominal: 20,
        category: { id: 2 },
      },
      { transactionDate: "2026-10-01", jenis: 7, nominal: 99 },
      { transactionDate: "2026-10-01", jenis: 1, nominal: "NaN" },
    ],
    [
      { id: 1, category_name: "Sama" },
      { id: 2, category_name: "Sama" },
    ],
    "2026-10-01",
    7,
  );
  assert.equal(model.count, 2);
  assert.equal(model.categories.length, 2);
  assert.equal(model.expense, 30);
});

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
/** What GET /transaksikeuangan/report answers for the rows above. */
const report = {
  date_from: "2026-09-25",
  date_to: "2026-10-01",
  days: 7,
  count: 3,
  income: 900,
  expense: 45,
  net: 855,
  mismatched: 0,
  undated: 0,
  invalid: 0,
  interval: "day",
  categories: [
    {
      category_id: 1,
      category_name: "Gaji",
      category_type: 1,
      amount: 900,
      count: 1,
    },
    {
      category_id: 2,
      category_name: "Belanja",
      category_type: 2,
      amount: 40,
      count: 1,
    },
    {
      category_id: null,
      category_name: null,
      category_type: 2,
      amount: 5,
      count: 1,
    },
  ],
  buckets: dayKeys("2026-10-01", 7).map((date) => ({
    date,
    income: date === "2026-09-25" ? 900 : 0,
    expense: date === "2026-10-01" ? 45 : 0,
  })),
};

test("the dashboard shows the same numbers from the report endpoint as from every row", () => {
  const local = buildOverview(transactions, categories, "2026-10-01", 7);
  const server = reportOverview(
    report,
    report.buckets,
    local.recent,
    dayKeys("2026-10-01", 7),
  );
  const strip = (model) => ({
    ...model,
    categories: model.categories.map(({ name, amount }) => ({ name, amount })),
  });
  assert.deepEqual(strip(server), strip(local));
});

test("the report page shows the same numbers from the report endpoint as from every row", () => {
  const range = { from: "2026-09-01", to: "2026-10-31" };
  const local = summarize({ id: 1 }, transactions, categories, range);
  const server = reportModel({ id: 1 }, report, report.buckets, range);
  for (const key of [
    "income",
    "expense",
    "net",
    "avgMonthlyExpense",
    "categoryTypeMismatches",
    "firstDate",
    "lastDate",
  ])
    assert.equal(server[key], local[key], key);
  for (const key of ["incomeCategoryRows", "expenseCategoryRows"])
    for (const [index, row] of local[key].entries())
      for (const field of [
        "id",
        "name",
        "amount",
        "count",
        "share",
        "unclassified",
      ])
        assert.equal(server[key][index][field], row[field], `${key} ${field}`);
  assert.deepEqual(
    server.months,
    local.months.map(({ month, income, expense }) => ({
      month,
      income,
      expense,
    })),
  );
  assert.equal(lastYearFrom("2026-10-31"), "2025-11-01");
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
