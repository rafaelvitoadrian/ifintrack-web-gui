import test from "node:test";
import assert from "node:assert/strict";
import { buildOverview, dateKey } from "../src/utils/overview.js";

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
