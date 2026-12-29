// Explicit opt-in: creates exactly one test user on the selected backend.
// Operator credentials and passwords stay in process memory; no token is logged.
const { chromium, expect } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");

(async () => {
  const identity = process.env.AKUN_TEST_IDENTITY;
  const password = process.env.AKUN_TEST_PASSWORD;
  const newPassword = process.env.AKUN_TEST_NEW_PASSWORD || password;
  if (!identity || !password || process.env.AKUN_TEST_ALLOW_CREATE !== "1")
    throw new Error("Set test credentials and AKUN_TEST_ALLOW_CREATE=1.");
  const host = process.env.AKUN_TEST_HOST || "http://127.0.0.1:9090";
  const url = process.env.AKUN_TEST_UI || "http://127.0.0.1:5186";
  const username =
    process.env.AKUN_TEST_NEW_USERNAME || `IFT_GAP_${Date.now()}`;
  const role = process.env.AKUN_TEST_ROLE || "Akun_User";
  const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
  const browser = await chromium.launch({
    headless: true,
    channel:
      process.env.PLAYWRIGHT_CHANNEL ||
      (fs.existsSync(edge) ? "msedge" : undefined),
  });
  let phase = "operator-login";
  let createAttempted = false;
  const requests = [];
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      timezoneId: "Asia/Jakarta",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (
        new URL(request.url()).pathname === "/__akun/api/v2/user" &&
        request.method() === "POST"
      )
        createAttempted = true;
    });
    page.on("response", (response) => {
      const pathname = new URL(response.url()).pathname;
      if (pathname.startsWith("/__akun/api/"))
        requests.push({
          method: response.request().method(),
          path: pathname,
          status: response.status(),
        });
    });
    const nav = (name) =>
      page
        .locator("aside.fin-sidebar")
        .getByRole("button", { name, exact: true });
    const login = async (loginIdentity, loginPassword) => {
      await page.getByLabel("Server API", { exact: true }).fill(host);
      await page.getByLabel("Versi API", { exact: true }).selectOption("v1");
      await page
        .getByLabel("Email / Username", { exact: true })
        .fill(loginIdentity);
      await page.getByLabel("Password", { exact: true }).fill(loginPassword);
      await page.getByRole("button", { name: "Masuk ke IFINTRACK" }).click();
      await expect(page.locator(".fin-shell")).toBeVisible({ timeout: 45000 });
    };
    const logout = async () => {
      await page.getByRole("button", { name: "Keluar", exact: true }).click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Ya, lanjutkan", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "Masuk ke IFINTRACK" }),
      ).toBeVisible();
    };
    await page.goto(url);
    await login(identity, password);
    phase = "role-catalog";
    await nav("User Roles").click();
    await page.getByLabel("Cari role", { exact: true }).fill(role);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(
      page.getByRole("cell", { name: role, exact: true }).first(),
    ).toBeVisible({ timeout: 30000 });
    phase = "create-user";
    await nav("Manajemen User").click();
    await page
      .getByRole("button", { name: "+ Tambah user", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Nama", { exact: true }).fill("IFINTRACK Gap Test");
    await dialog.getByLabel("Username", { exact: true }).fill(username);
    // The backend's login contract uses EMAIL as the login identifier, which
    // also accepts a plain username. Keep it equal to the test username.
    await dialog.getByLabel("Email", { exact: true }).fill(username);
    await dialog.getByLabel("Password", { exact: true }).fill(newPassword);
    await dialog
      .getByLabel("Retype password", { exact: true })
      .fill(newPassword);
    for (let step = 0; step < 3; step++)
      await dialog.getByRole("button", { name: "Next", exact: true }).click();
    await dialog.getByLabel("Cari short name role", { exact: true }).fill(role);
    await dialog
      .getByRole("button", { name: "Cari role", exact: true })
      .click();
    await dialog
      .getByRole("checkbox", { name: `Pilih role ${role}`, exact: true })
      .check();
    await dialog.getByRole("button", { name: "Finish", exact: true }).click();
    await expect(dialog).toHaveCount(0, { timeout: 120000 });
    const userRow = page
      .getByRole("row")
      .filter({
        has: page.getByRole("cell", { name: username, exact: true }).first(),
      });
    await expect(userRow).toBeVisible({ timeout: 30000 });
    await expect(userRow).toContainText(`AKN/${username.toUpperCase()}`);
    await expect(userRow).toContainText(role);
    phase = "edit-new-user";
    await userRow.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(dialog.getByLabel("Username", { exact: true })).toHaveValue(
      username,
    );
    await dialog
      .getByLabel("Nama", { exact: true })
      .fill("IFINTRACK Gap Test Verified");
    await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
    await page
      .getByRole("dialog")
      .filter({ hasText: "Simpan perubahan user?" })
      .getByRole("button", { name: "Ya, simpan", exact: true })
      .click();
    await expect(dialog).toHaveCount(0, { timeout: 120000 });
    await expect(userRow).toContainText("IFINTRACK Gap Test Verified");
    phase = "new-user-login";
    await logout();
    await login(username, newPassword);
    await expect(
      page.getByRole("button", {
        name: `Pengaturan profil ${username}`,
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText("Belum ada akun keuangan. Buat akun dahulu.", {
        exact: true,
      }),
    ).toBeVisible({ timeout: 30000 });
    phase = "session-reload";
    await page.reload();
    await expect(page.locator(".fin-shell")).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: `Pengaturan profil ${username}`,
        exact: true,
      }),
    ).toBeVisible();
    expect(
      requests.filter(
        (item) => item.method === "POST" && item.path === "/__akun/api/v2/user",
      ),
    ).toHaveLength(1);
    expect(errors).toEqual([]);
    await page.screenshot({
      path: path.resolve(
        __dirname,
        "../verification/users-live-new-session.png",
      ),
    });
    console.log(
      JSON.stringify({
        passed: true,
        username,
        role,
        apiHost: host,
        phase,
        createCount: 1,
        requests,
      }),
    );
  } catch (error) {
    // Do not print Playwright call logs: they can include filled credentials.
    console.error(
      JSON.stringify({
        passed: false,
        phase,
        username,
        createAttempted,
        errorType: error.name,
        requests,
      }),
    );
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch(() => {
  console.error(
    "Live user test could not start. Check its opt-in environment settings.",
  );
  process.exitCode = 1;
});
