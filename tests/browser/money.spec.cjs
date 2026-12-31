const { test, expect } = require("@playwright/test");
const { permissionProfiles } = require("./permission-fixture.cjs");

/** Two accounts, a server with transfers and budgets, and Tebby's quick entry. */
async function open(page, { grants, failSave = 0, oneAccount = false } = {}) {
  const errors = [];
  const sent = [];
  const rows = [];
  const budgets = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-10-18T05:00:00Z"));
  await page.addInitScript(() => {
    let runtime;
    Object.defineProperty(window, "__AKUN_RUNTIME__", {
      configurable: true,
      get: () => runtime,
      set: (value) => {
        runtime = { ...value, ai: { ...value.ai, agentEnabled: true } };
      },
    });
    localStorage.setItem("fintrack.token", "fixture-token");
    localStorage.setItem("fintrack.identity", "wita@example.test");
    localStorage.setItem("fintrack.host", "http://fixture.invalid");
    localStorage.setItem("fintrack.loginAt", String(Date.now()));
    sessionStorage.setItem(
      "fintrack.tabs",
      JSON.stringify({
        seq: 2,
        activeId: 1,
        tabs: [{ id: 1, route: "transaksi", params: {}, akunId: 1 }],
      }),
    );
  });
  await page.route("**/__akun/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/__akun/, "");
    const write = ["POST", "PUT", "DELETE"].includes(request.method());
    const body = write && request.postData() ? request.postDataJSON() : null;
    const json = (data, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    if (write) sent.push([request.method(), path, body]);
    if (path === "/agent/quick-entry")
      return json({
        items: [
          {
            name: "Kopi",
            amount: 25000,
            type: 2,
            categoryId: 11,
            date: "2026-10-18",
          },
          {
            name: "Parkir",
            amount: 5000,
            type: 2,
            categoryId: null,
            date: "2026-10-18",
          },
          {
            name: "Gaji",
            amount: 4500000,
            type: 1,
            categoryId: 10,
            date: "2026-10-17",
          },
        ],
      });
    if (path === "/api/v2/user/fetchAuthorizedPermissionProfiles")
      return json(permissionProfiles(grants));
    if (path === "/api/v1/akunkeuangan")
      return json({
        data: [
          { id: 1, name: "Dompet", accountNumber: "AKN001", saldo: 800000 },
          { id: 2, name: "Tabungan", accountNumber: "AKN002", saldo: 0 },
        ].slice(0, oneAccount ? 1 : 2),
      });
    if (path === "/api/v1/category/lists")
      return json({
        data: [
          { id: 10, category_name: "Gaji", category_type: 1 },
          { id: 11, category_name: "Makanan", category_type: 2 },
        ],
      });
    if (path === "/api/v1/transfer") {
      const side = {
        nominal: body.nominal,
        transactionDate: body.transactionDate,
      };
      const first = sent.filter(([, to]) => to === path).length === 1;
      if (first)
        rows.push({
          ...side,
          id: 501,
          name: "Transfer ke Tabungan",
          jenis: 2,
          transfer: {
            id: body.requestId,
            account: { id: 2, name: "Tabungan" },
          },
        });
      // The first answer gets lost after the server has saved the transfer.
      return first ? json({ message: "Gateway fixture" }, 502) : json({}, 409);
    }
    if (path === "/api/v1/budget" && !write)
      return json({ IdAkun: 1, data: budgets });
    if (path === "/api/v1/budget") {
      if (budgets.length && request.method() === "POST") return json({}, 409);
      budgets.splice(0, 1, {
        id: 7,
        category_id: body.category_id,
        category_name: "Makanan",
        period: body.period,
        date_from: "2026-10-01",
        date_to: "2026-10-31",
        days_left: 14,
        amount: body.amount,
        spent: 900000,
        remaining: body.amount - 900000,
        daily_average: 50000,
        projected: 1550000,
        recommended_daily: 7142.86,
      });
      return json({ id: 7 });
    }
    if (path === "/api/v1/budget/7") {
      budgets.length = 0;
      return json(true);
    }
    if (path === "/api/v1/transaksikeuangan/detail")
      return json({ data: rows.find((row) => row.id === 501) });
    if (path === "/api/v1/transaksikeuangan" && write) {
      const count = sent.filter(([, to]) => to === path).length;
      if (count === failSave)
        return json({ message: "Koneksi fixture gagal" }, 503);
      rows.push({ ...body, id: 600 + count });
      return json(body);
    }
    if (path === "/api/v1/transaksikeuangan/lists") return json({ data: rows });
    return json({ data: [] });
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Transaksi", exact: true }),
  ).toBeVisible();
  return { errors, sent: (path) => sent.filter(([, to]) => to === path) };
}
const button = (scope, name) =>
  scope.getByRole("button", { name, exact: true });

test("a transfer is recorded once and cannot be edited afterwards", async ({
  page,
}) => {
  const { errors, sent } = await open(page);
  await button(page, "Transfer").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nominal").fill("500000");
  await dialog.getByLabel("Biaya transfer").fill("2500");
  await dialog.getByLabel("Ke kantong").selectOption("1");
  await button(dialog, "Transfer").click();
  await expect(dialog.getByRole("alert")).toContainText(
    "dua kantong yang berbeda",
  );
  expect(sent("/api/v1/transfer")).toHaveLength(0);
  await dialog.getByLabel("Ke kantong").selectOption("2");
  await button(dialog, "Transfer").click();
  await expect(dialog.getByRole("alert")).toContainText("Gateway fixture");
  await button(dialog, "Transfer").click();
  await expect(dialog).toHaveCount(0);
  const [first, second] = sent("/api/v1/transfer").map(([, , body]) => body);
  expect(first).toMatchObject({
    fromAccount: 1,
    toAccount: 2,
    nominal: 500000,
    fee: 2500,
    description: null,
  });
  expect(second.requestId).toBe(first.requestId);

  const row = page.getByRole("row", { name: /Transfer ke Tabungan/ });
  await expect(row).toContainText("Antar kantong");
  await expect(button(row, "Edit")).toHaveCount(0);
  await button(row, "Detail").click();
  await expect(dialog).toContainText("Tabungan");
  await expect(button(dialog, "Edit")).toHaveCount(0);
  await button(dialog, "Hapus").click();
  await expect(page.getByRole("dialog")).toContainText(
    "kedua kantong terhapus",
  );
  expect(errors).toEqual([]);
});

test("transfers need two accounts, and writing needs permission", async ({
  page,
}) => {
  await open(page, { oneAccount: true });
  await expect(button(page, "Catat dengan AI")).toBeEnabled();
  await expect(button(page, "Transfer")).toHaveCount(0);
});

test("read-only users see no transfer, quick entry or budget actions", async ({
  page,
}) => {
  await open(page, {
    grants: {
      AkunKeuangan: "View",
      Category: "View",
      Transaction: "View",
      "AI Chatbot": "Approve",
    },
  });
  for (const name of ["Transfer", "Catat dengan AI", "Catat transaksi"])
    await expect(button(page, name)).toHaveCount(0);
  await button(page.locator(".fin-shell > .sidebar"), "Anggaran").click();
  await expect(
    page.getByRole("heading", { name: "Belum ada anggaran" }),
  ).toBeVisible();
  await expect(button(page, "Buat anggaran")).toHaveCount(0);
});

test("a budget is created, explained, edited and deleted", async ({ page }) => {
  const { errors, sent } = await open(page);
  await button(page.locator(".fin-shell > .sidebar"), "Anggaran").click();
  const dialog = page.getByRole("dialog");
  const fill = async (opener, amount) => {
    await opener.click();
    await dialog.getByLabel("Batasi").selectOption({ label: "Makanan" });
    await dialog.getByLabel("Batas pengeluaran").fill(amount);
    await button(dialog, "Simpan").click();
  };
  await button(page, "Buat anggaran").click();
  await expect(dialog.getByLabel("Batasi").locator("option")).toHaveText([
    "Semua pengeluaran",
    "Makanan",
  ]);
  await button(dialog, "Batal").click();
  await fill(button(page, "Buat anggaran"), "1000000");
  const item = page.locator(".budget-list > li");
  await expect(item).toContainText(/Sisa Rp\s100\.000\. Dengan pola ini/);
  await fill(button(page, "Buat anggaran"), "2000000");
  await expect(dialog.getByRole("alert")).toContainText("sudah punya anggaran");
  await button(dialog, "Batal").click();
  await fill(button(page, "Edit anggaran Makanan"), "800000");
  await expect(item).toContainText(/Lewat Rp\s100\.000 dari batas/);
  expect(sent("/api/v1/budget").at(-1)).toEqual([
    "PUT",
    "/api/v1/budget",
    { id: 7, idAkun: 1, category_id: 11, period: "month", amount: 800000 },
  ]);
  await button(page, "Hapus anggaran Makanan").click();
  await button(dialog, "Hapus").click();
  await expect(
    page.getByRole("heading", { name: "Belum ada anggaran" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("quick entry saves what was reviewed and never repeats a saved row", async ({
  page,
}) => {
  const { errors, sent } = await open(page, { failSave: 2 });
  await button(page, "Catat dengan AI").click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("textbox")
    .fill("kopi 25 ribu, parkir 5 ribu, gaji 4,5 juta");
  await button(dialog, "Baca catatan").click();
  await expect(button(dialog, "Simpan 3 transaksi")).toBeVisible();
  expect(sent("/api/v1/transaksikeuangan")).toHaveLength(0);
  expect(sent("/agent/quick-entry")[0][2]).toEqual({
    accountId: 1,
    text: "kopi 25 ribu, parkir 5 ribu, gaji 4,5 juta",
  });
  await dialog.getByLabel("Nominal").first().fill("27000");
  await button(dialog, "Buang Parkir dari daftar").click();
  await button(dialog, "Simpan 2 transaksi").click();
  await expect(dialog.getByRole("alert")).toContainText(
    "1 transaksi tersimpan, 1 belum",
  );
  await button(dialog, "Simpan 1 transaksi").click();
  await expect(dialog).toHaveCount(0);
  expect(
    sent("/api/v1/transaksikeuangan").map(([, , body]) => [
      body.name,
      body.nominal,
      body.jenis,
      body.category?.id,
      body.transactionDate.slice(0, 10),
    ]),
  ).toEqual([
    ["Kopi", 27000, 2, 11, "2026-10-18"],
    ["Gaji", 4500000, 1, 10, "2026-10-17"],
    ["Gaji", 4500000, 1, 10, "2026-10-17"],
  ]);
  expect(errors).toEqual([]);
});
