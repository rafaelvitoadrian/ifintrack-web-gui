import test from "node:test";
import assert from "node:assert/strict";
import {
  spendingSummary,
  listTransactions,
  financeTools,
} from "../src/tools.js";
import { money } from "../src/money.js";
import type { FinanceClient, Transaction } from "../src/financial-tracker.js";
const rows: Transaction[] = [
  {
    id: 1,
    idAkunKeuangan: 1,
    nominal: "0.1",
    jenis: 2,
    transactionDate: "2026-09-01T08:00:00",
    category: { id: 10 },
  },
  {
    id: 2,
    idAkunKeuangan: 1,
    nominal: "0.2",
    jenis: 2,
    transactionDate: "2026-09-30T08:00:00",
    category: { id: 10 },
  },
  {
    id: 3,
    idAkunKeuangan: 1,
    nominal: "1000.75",
    jenis: 1,
    transactionDate: "2026-09-02T08:00:00",
  },
  {
    id: 4,
    idAkunKeuangan: 1,
    nominal: "999",
    jenis: 2,
    transactionDate: "2026-10-01T08:00:00",
  },
];
const client: FinanceClient = {
  accounts: async () => [{ id: 1, name: "Utama" }],
  categories: async () => [
    { id: 10, category_name: "Makan", category_type: 2 },
  ],
  transactions: async () => rows,
};
const period = { from: "2026-09-01", to: "2026-09-30" };
test("summary uses exact fractional arithmetic, inclusive calendar dates and actual categories", async () => {
  const result = await spendingSummary(client, period);
  assert.equal(result.expense, "0.3");
  assert.equal(result.income, "1000.75");
  assert.equal(result.net, "1000.45");
  assert.equal(result.transactionCount, 3);
  assert.deepEqual(result.topCategories, [
    { name: "Makan", total: "0.3", count: 2 },
  ]);
});
test("empty data is a complete zero, never an invented estimate", async () => {
  assert.equal(
    (await spendingSummary({ ...client, transactions: async () => [] }, period))
      .expense,
    "0",
  );
});
test("unknown ownership is rejected before reading transactions", async () => {
  await assert.rejects(
    spendingSummary(client, { ...period, accountId: 99 }),
    /Rekening/,
  );
});
test("invalid/missing dates or data read errors abort rather than report partial totals", async () => {
  await assert.rejects(
    spendingSummary(
      {
        ...client,
        transactions: async () => [{ ...rows[0], transactionDate: "" }],
      },
      period,
    ),
  );
  await assert.rejects(
    spendingSummary(
      {
        ...client,
        categories: async () => {
          throw new Error("offline");
        },
      },
      period,
    ),
    /offline/,
  );
});
test("pagination is bounded, sorted and does not expose raw entity data", async () => {
  const result = await listTransactions(client, { ...period, limit: 1 });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, 2);
  assert.equal(result.nextOffset, 1);
  assert.equal(result.total, 3);
  assert.equal((await listTransactions(client, { ...period })).limit, 10);
  assert(!("idAkunKeuangan" in result.items[0]));
  assert(!("description" in result.items[0]));
  await assert.rejects(listTransactions(client, { ...period, limit: 26 }));
});
test("tool schemas reject calendar errors, reversed periods and unexpected execution options", async () => {
  for (const value of [
    { ...period, from: "2026-02-30" },
    { ...period, from: "2027-01-01" },
    { ...period, token: "secret" },
  ])
    await assert.rejects(spendingSummary(client, value));
  assert.deepEqual(Object.keys(financeTools()).sort(), [
    "get_spending_summary",
    "list_transactions",
  ]);
});
test("money preserves decimal strings and refuses unsafe numeric precision or negative values", () => {
  assert.equal(money("9007199254740993.125").toFixed(), "9007199254740993.125");
  assert.equal(money(0.1).plus(money(0.2)).toFixed(), "0.3");
  for (const value of [
    -1,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    "1e20",
    "0.1234567890123",
  ])
    assert.throws(() => money(value));
});
test("category classification matches existing report rules without using float sums", async () => {
  const result = await spendingSummary(
    {
      ...client,
      categories: async () => [
        { id: 10, category_name: "Gaji", category_type: 1 },
      ],
    },
    period,
  );
  assert.equal(result.expense, "0");
  assert.equal(result.income, "1001.05");
});
