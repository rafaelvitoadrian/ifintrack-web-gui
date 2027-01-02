const { test, expect } = require("@playwright/test");
const { permissionProfiles } = require("./permission-fixture.cjs");

const phone = { width: 390, height: 844 };
const budget = {
  id: 7,
  category_id: 11,
  category_name: "Makanan",
  period: "month",
  date_from: "2026-10-01",
  date_to: "2026-10-31",
  days_left: 14,
  amount: 1000000,
  spent: 900000,
  remaining: 100000,
  daily_average: 50000,
  projected: 1550000,
  recommended_daily: 7142,
};
const names = ["START", "ERROR", "STOP", "WARN", "CREATED", "UPDATED"];

/** `answers` maps a path to its body, or to a function of the request. */
async function open(page, route, answers = {}) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-10-18T05:00:00Z"));
  await page.addInitScript((route) => {
    localStorage.setItem("fintrack.token", "fixture-token");
    localStorage.setItem("fintrack.identity", "wita@example.test");
    localStorage.setItem("fintrack.host", "http://fixture.invalid");
    localStorage.setItem("fintrack.loginAt", String(Date.now()));
    sessionStorage.setItem(
      "fintrack.tabs",
      JSON.stringify({
        seq: 2,
        activeId: 1,
        tabs: [{ id: 1, route, params: {}, akunId: 1 }],
      }),
    );
  }, route);
  const bodies = {
    "/api/v2/user/fetchAuthorizedPermissionProfiles": permissionProfiles(),
    "/api/v1/akunkeuangan": {
      data: [
        {
          id: 1,
          name: "Tabungan Keluarga Besar Bersama 2026",
          accountNumber: "AKN001",
          saldo: 1234567890,
        },
        { id: 2, name: "Dompet", accountNumber: "AKN002", saldo: 0 },
      ],
    },
    "/api/v1/category/lists": {
      data: [{ id: 11, category_name: "Makanan", category_type: 2 }],
    },
    "/api/v1/budget": { data: [budget] },
    "/event/eventtypes": ["WEB_REQUEST", "SYSTEM_EVENT"],
    "/event/evententrynames": names,
    "/event/events": [],
    ...answers,
  };
  await page.route("**/__akun/**", async (request) => {
    const path = new URL(request.request().url()).pathname.slice(7);
    const given = bodies[path];
    const body = typeof given === "function" ? given(request) : given;
    if (body?.status && body.body !== undefined) return request.fulfill(body);
    return request.fulfill({ json: body ?? { data: [] } });
  });
  await page.goto("/");
  return errors;
}
const button = (scope, name) =>
  scope.getByRole("button", { name, exact: true });
/** True when the middle of the element is on screen and nothing covers it. */
const reachable = (locator) =>
  locator.evaluate((element) => {
    element.scrollIntoView({ block: "nearest" });
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return Boolean(hit) && (element.contains(hit) || hit.contains(element));
  });

for (const [route, title, action] of [
  ["dashboard", /Halo/, "Catat transaksi"],
  ["anggaran", "Anggaran", "Buat anggaran"],
])
  test(`${route}: a budget row leaves the other buttons usable on a phone`, async ({
    page,
  }) => {
    await page.setViewportSize(phone);
    await open(page, route);
    await expect(
      page.getByRole("heading", { name: title }).first(),
    ).toBeVisible();
    await expect(page.locator(".budget-list > li")).toBeVisible();
    await button(page, action).first().click({ timeout: 3000 });
    await expect(page.getByRole("dialog")).toBeVisible();
  });

for (const size of [
  { width: 320, height: 640 },
  { width: 844, height: 390 },
  { width: 1100, height: 620 },
])
  test(`dropdowns stay on screen at ${size.width}x${size.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const errors = await open(page, "audit");
    const inside = async (panel) => {
      await expect(panel).toBeVisible();
      await expect(async () => {
        const box = await panel.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(size.width);
        expect(box.y + box.height).toBeLessThanOrEqual(size.height);
      }).toPass({ timeout: 3000 });
    };
    await button(page, "Entry name").click();
    const filter = page.locator(".ops-multi-popup:visible");
    await inside(filter);
    for (const name of names)
      expect(await reachable(filter.getByLabel(name)), name).toBe(true);
    await filter.getByLabel("UPDATED").check();
    await button(filter, "OK").click();
    await expect(filter).toHaveCount(0);
    await expect(button(page, "Entry name")).toContainText("UPDATED");

    await page.getByLabel("Pencarian cepat").fill("a");
    const results = page.locator(".search-results");
    await inside(results);
    expect(await reachable(results.getByRole("button").last())).toBe(true);
    await page.mouse.click(size.width - 3, size.height - 3);
    await expect(results).toHaveCount(0);
    expect(errors).toEqual([]);
  });

test("long choices wrap inside the screen", async ({ page }) => {
  await page.setViewportSize(phone);
  await open(page, "transaksi");
  await button(page, "Transfer").click();
  const field = page.getByRole("dialog").getByLabel("Dari kantong");
  await field.click();
  const [list, width] = await field.evaluate((element) => [
    [...element.options].map((option) => option.getBoundingClientRect().right),
    window.innerWidth,
  ]);
  expect(Math.max(...list)).toBeLessThanOrEqual(width);
});

for (const [name, body] of [
  ["null", { data: null }],
  ["no fields", { data: {} }],
  ["null rows", { data: [null] }],
])
  test(`home survives an answer with ${name}`, async ({ page }) => {
    const errors = await open(page, "dashboard", {
      "/api/v1/budget": body,
      "/api/v1/transaksikeuangan/overview": body,
      "/api/v1/transaksikeuangan/lists": body,
    });
    await expect(page.getByRole("heading", { name: /Halo/ })).toBeVisible();
    await expect(page.getByText("Total saldo")).toBeVisible();
    await expect(page.locator(".error-boundary")).toHaveCount(0);
    await expect(page.getByText("Cannot read properties")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

test("a failing server is explained and can be tried again", async ({
  page,
}) => {
  let broken = true;
  await open(page, "kategori", {
    "/api/v1/category/lists": () =>
      broken
        ? { status: 502, body: "<html><h1>502 Bad Gateway</h1>nginx</html>" }
        : { data: [{ id: 11, category_name: "Makanan", category_type: 2 }] },
  });
  const alert = page.locator(".workspace").getByRole("alert");
  await expect(alert).toContainText("Server sedang bermasalah");
  await expect(alert.locator("strong")).not.toContainText(/nginx|<h1>/);
  broken = false;
  await button(alert, "Coba lagi").click();
  await expect(button(page, "Makanan")).toBeVisible();
});

test("the failure of an action stays on screen until it is closed", async ({
  page,
}) => {
  await open(page, "anggaran", {
    "/api/v1/budget/7": {
      status: 500,
      body: JSON.stringify({ error: "Internal Server Error" }),
    },
  });
  await button(page, "Hapus anggaran Makanan").click();
  await button(page.getByRole("dialog"), "Hapus").click();
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Server sedang bermasalah");
  await page.clock.runFor(60000);
  await expect(toast).toBeVisible();
  await toast.getByRole("button").click();
  await expect(toast).toHaveCount(0);
});

test("a page file that cannot be loaded leaves the menu usable", async ({
  page,
}) => {
  await page.route("**/src/pages/Reports.jsx*", (route) => route.abort());
  await page.route("**/src/pages/Report.jsx*", (route) => route.abort());
  await open(page, "report");
  const failed = page.locator(".error-boundary");
  await expect(failed).toContainText("Halaman belum dapat dimuat");
  await expect(button(failed, "Muat ulang halaman")).toBeVisible();
  await button(page.locator(".fin-shell > .sidebar"), "Kategori").click();
  await expect(button(page, "Makanan")).toBeVisible();
});

test("an unexpected failure is shown instead of passing in silence", async ({
  page,
}) => {
  await open(page, "kategori");
  await expect(button(page, "Makanan")).toBeVisible();
  await page.evaluate(() => {
    Promise.reject(new TypeError("Cannot read properties of undefined"));
  });
  const toast = page.locator(".toast");
  await expect(toast).toContainText("tidak lengkap");
  await expect(toast).not.toContainText("Cannot read");
});

test("losing the connection is announced", async ({ page, context }) => {
  await open(page, "kategori");
  await expect(button(page, "Makanan")).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText("Anda sedang offline")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("Anda sedang offline")).toHaveCount(0);
  await expect(button(page, "Makanan")).toBeVisible();
});
