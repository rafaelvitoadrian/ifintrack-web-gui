import test from "node:test";
import assert from "node:assert/strict";
import { budgetStatus } from "../src/utils/budget.js";
import { entryDate } from "../src/utils/transactions.js";
import {
  assertRequestPermission,
  installPermissionPolicy,
} from "../src/services/authorization.js";
import { canViewRoute, permissionIndex } from "../src/utils/permissions.js";

const plain = (text) => text.replace(/\u00a0/g, " ");
const budget = (values) => ({
  period: "month",
  date_from: "2026-10-01",
  date_to: "2026-10-31",
  days_left: 14,
  amount: 1000,
  spent: 500,
  remaining: 500,
  projected: 900,
  recommended_daily: 36,
  ...values,
});

test("a budget says in words how it is going", () => {
  const status = (values) => {
    const { tone, text } = budgetStatus(budget(values));
    return [tone, plain(text)];
  };
  assert.deepEqual(status({}), [
    "",
    "Sisa Rp 500, sekitar Rp 36 per hari sampai akhir bulan.",
  ]);
  assert.deepEqual(status({ spent: 850, remaining: 150 })[0], "near");
  assert.deepEqual(status({ projected: 1200 }), [
    "near",
    "Sisa Rp 500. Dengan pola ini, pengeluaran sampai akhir bulan sekitar Rp 1.200.",
  ]);
  // On the second day one purchase says nothing about the month.
  assert.equal(status({ days_left: 30, projected: 9000 })[0], "");
  assert.deepEqual(status({ days_left: 1 }), [
    "",
    "Sisa Rp 500 untuk hari ini.",
  ]);
  assert.deepEqual(status({ spent: 1000, remaining: 0 }), [
    "near",
    "Batas sudah terpakai semua.",
  ]);
  assert.deepEqual(status({ spent: 1300, remaining: -300 }), [
    "over",
    "Lewat Rp 300 dari batas.",
  ]);
});

test("transfers and budgets need Initiate on transactions", () => {
  const seen = [];
  const restore = installPermissionPolicy(({ requirements }) => {
    seen.push(requirements);
    return false;
  });
  for (const [method, path] of [
    ["POST", "/api/v1/transfer"],
    ["PUT", "/api/v1/budget"],
    ["DELETE", "/api/v1/budget/7"],
  ])
    assert.throws(() => assertRequestPermission(method, path, {}));
  assert.doesNotThrow(() =>
    assertRequestPermission("GET", "/api/v1/budget", {}),
  );
  assert.deepEqual(seen, Array(3).fill([["transaksi", "initiate"]]));
  restore();
});

test("the budget page needs the three financial functions", () => {
  const index = (...names) =>
    permissionIndex([
      {
        userRoles: [
          {
            userRoleFunctions: names.map((functionName) => ({
              function: { functionName },
              accessLevel: { accessLevelName: "View" },
            })),
          },
        ],
      },
    ]);
  assert.equal(canViewRoute(index("Transaction"), "anggaran"), false);
  assert.equal(
    canViewRoute(index("Transaction", "Category", "AkunKeuangan"), "anggaran"),
    true,
  );
});

test("a quick entry of another day is saved at noon of that day", () => {
  const now = new Date(2026, 9, 18, 23, 30);
  assert.equal(entryDate("2026-10-18", now), now);
  assert.equal(entryDate("2026-10-17", now), "2026-10-17T12:00:00");
});
