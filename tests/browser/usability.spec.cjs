const { test, expect } = require("@playwright/test");
const { permissionProfiles } = require("./permission-fixture.cjs");

async function setup(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-10-21T05:00:00Z"));
  await page.addInitScript(() => {
    localStorage.setItem("fintrack.token", "usability-fixture");
    localStorage.setItem("fintrack.identity", "fixture@example.test");
    localStorage.setItem("fintrack.host", "http://fixture.invalid");
    localStorage.setItem("fintrack.loginAt", String(Date.now()));
    localStorage.setItem("fintrack.theme", "light");
    localStorage.setItem("akun.token", "untouched-original-session");
    sessionStorage.setItem(
      "fintrack.tabs",
      JSON.stringify({
        seq: 3,
        activeId: 1,
        tabs: [
          { id: 1, route: "dashboard", params: {}, akunId: 1 },
          { id: 2, route: "dashboard", params: {}, akunId: 2 },
        ],
      }),
    );
  });
  const accounts = [
    {
      id: 1,
      name: "Tabungan Keluarga",
      accountNumber: "AKN001",
      saldo: 1234567890123,
    },
    {
      id: 2,
      name: "Tabungan Keluarga",
      accountNumber: "AKN002",
      saldo: 5000000,
    },
  ];
  const categories = [
    { id: 1, category_name: "Belanja", category_type: 2 },
    { id: 2, category_name: "Koreksi tagihan", category_type: 2 },
  ];
  const transactions = [
    {
      id: 10,
      name: "Belanja",
      nominal: 500000,
      jenis: 2,
      transactionDate: "2026-10-20T12:00:00",
      category: categories[0],
    },
    {
      id: 11,
      name: "Koreksi tagihan",
      nominal: -200000,
      jenis: 2,
      transactionDate: "2026-10-20T13:00:00",
      category: categories[1],
    },
  ];
  await page.route("**/__akun/**", (route) => {
    const url = new URL(route.request().url());
    let data = {};
    if (
      url.pathname === "/__akun/api/v2/user/fetchAuthorizedPermissionProfiles"
    )
      data = permissionProfiles();
    if (url.pathname === "/__akun/api/v1/akunkeuangan")
      data = { data: accounts };
    if (url.pathname === "/__akun/api/v1/category/lists")
      data = { data: categories };
    if (url.pathname === "/__akun/api/v1/transaksikeuangan/lists")
      data = {
        data: url.searchParams.get("idAkun") === "1" ? transactions : [],
      };
    if (url.pathname === "/__akun/ai/config") data = { enabled: false };
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(data),
    });
  });
  await page.goto("/");
  await expect(page.locator(".fin-metrics")).toBeVisible();
  return errors;
}

test("large monetary values can be reached by keyboard without escaping mobile cards", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 844 });
  const errors = await setup(page);
  const value = page.getByRole("group", {
    name: /Saldo kantong:.*1\.234\.567\.890\.123/,
  });
  await expect(value).toBeVisible();
  const dimensions = await value.evaluate((element) => ({
    width: element.clientWidth,
    content: element.scrollWidth,
    right: element.getBoundingClientRect().right,
  }));
  expect(dimensions.content).toBeGreaterThan(dimensions.width);
  expect(dimensions.right).toBeLessThanOrEqual(360);
  await value.focus();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(() => value.evaluate((element) => element.scrollLeft))
    .toBeGreaterThan(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("signed corrections do not claim impossible shares and account tabs remain distinct", async ({
  page,
}) => {
  const errors = await setup(page);
  await expect(
    page.getByText("Koreksi pengeluaran", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".fin-insights")).toContainText(
    "Pengeluaran bersih",
  );
  await expect(page.locator(".fin-insights")).not.toContainText("167%");
  const first = page.getByRole("tab", {
    name: "Beranda · Tabungan Keluarga · AKN001",
    exact: true,
  });
  const second = page.getByRole("tab", {
    name: "Beranda · Tabungan Keluarga · AKN002",
    exact: true,
  });
  await expect(first.locator("small")).toBeVisible();
  await expect(second.locator("small")).toBeVisible();
  await second.click();
  await expect(second).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".fin-metric").first()).toContainText("5.000.000");
  await second.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(first).toHaveAttribute("aria-selected", "true");
  await expect(first).toBeFocused();
  expect(errors).toEqual([]);
});

test("mobile navigation offers confirmed logout without resetting the original workspace", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = await setup(page);
  await page.getByRole("button", { name: "Buka menu", exact: true }).click();
  const menu = page.getByRole("dialog", { name: "Menu navigasi" });
  await menu.getByRole("button", { name: "Keluar", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Keluar", exact: true })
    .getByRole("button", { name: "Batal", exact: true })
    .click();
  await expect(menu).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("fintrack.token")),
  ).toBe("usability-fixture");
  await menu.getByRole("button", { name: "Keluar", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Keluar", exact: true })
    .getByRole("button", { name: "Ya, lanjutkan", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Selamat datang kembali" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("fintrack.token")),
  ).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("akun.token"))).toBe(
    "untouched-original-session",
  );
  expect(errors).toEqual([]);
});
