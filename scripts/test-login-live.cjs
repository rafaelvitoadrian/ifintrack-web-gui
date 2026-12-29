// Opt-in live read-only verification. Credentials are supplied through the
// environment; never print them, the response bodies, or the issued tokens.
const { chromium, expect } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");

(async () => {
  const identity = process.env.AKUN_TEST_IDENTITY;
  const password = process.env.AKUN_TEST_PASSWORD;
  if (!identity || !password)
    throw new Error(
      "Set AKUN_TEST_IDENTITY and AKUN_TEST_PASSWORD for the test account.",
    );
  const host = process.env.AKUN_TEST_HOST || "http://192.168.100.210:9090";
  const url = process.env.AKUN_TEST_UI || "http://127.0.0.1:5186";
  const report = {
    checkedAt: new Date().toISOString(),
    host,
    url,
    readOnly: true,
    scenarios: [],
  };
  const { permissionIndex, needsAccounts, canViewRoute } =
    await import("../src/utils/permissions.js");
  const { routes } = await import("../src/utils/tabs.js");
  const { API } = await import("../src/services/api.js");
  const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
  const browser = await chromium.launch({
    headless: true,
    channel:
      process.env.PLAYWRIGHT_CHANNEL ||
      (fs.existsSync(edge) ? "msedge" : undefined),
  });
  try {
    for (const scenario of [
      { mode: "v1" },
      { mode: "v2" },
      { mode: "v2", injectFailure: true },
    ]) {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        const errors = [],
          attempts = [];
        let accountsStatus = null;
        let protectedReads = 0;
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("response", (response) => {
          const path = new URL(response.url()).pathname;
          if (/\/api\/v1\/user\/login(?:v2)?$/.test(path))
            attempts.push({ path, status: response.status() });
          if (path === "/__akun/api/v1/akunkeuangan")
            accountsStatus = response.status();
        });
        page.on("request", (request) => {
          if (new URL(request.url()).pathname === "/__akun/api/v1/akunkeuangan")
            protectedReads++;
        });
        if (scenario.injectFailure)
          await page.route("**/__akun/api/v1/user/loginv2", (route) =>
            route.fulfill({
              status: 500,
              contentType: "application/json",
              body: JSON.stringify({
                message:
                  "Simulated SessionKernel failure for fallback verification",
              }),
            }),
          );
        await page.goto(url);
        await page.getByLabel("Server API", { exact: true }).fill(host);
        await page
          .getByLabel("Versi API", { exact: true })
          .selectOption(scenario.mode);
        await page
          .getByLabel("Email / Username", { exact: true })
          .fill(identity);
        await page.getByLabel("Password", { exact: true }).fill(password);
        const permissionResponse = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname ===
              "/__akun/api/v2/user/fetchAuthorizedPermissionProfiles" &&
            response.request().method() === "GET",
          { timeout: 45000 },
        );
        await page.getByRole("button", { name: "Masuk ke IFINTRACK" }).click();
        await expect(page.locator(".fin-shell")).toBeVisible({
          timeout: 30000,
        });
        const permissions = await permissionResponse;
        const session = await page.evaluate(() => ({
          mode: localStorage.getItem("fintrack.loginMode"),
          hasToken: !!localStorage.getItem("fintrack.token"),
        }));
        expect(session.hasToken).toBe(true);
        const fallback = attempts.length === 2;
        expect(session.mode).toBe(fallback ? "v1" : scenario.mode);
        if (scenario.injectFailure) {
          expect(attempts.map((row) => row.status)).toEqual([500, 200]);
          await expect(
            page.getByText(
              "Login berhasil menggunakan jalur standar. Selamat datang.",
              { exact: true },
            ),
          ).toBeVisible();
        } else
          expect(attempts.map((row) => row.status)).toEqual(
            fallback ? [500, 200] : [200],
          );
        let workspace;
        let allowedRoutes = [];
        if (!permissions.ok()) {
          await expect(page.getByRole("alert")).toBeVisible();
          await expect(
            page.locator(".fin-shell > .sidebar nav").getByRole("button"),
          ).toHaveCount(0);
          expect(protectedReads).toBe(0);
          workspace = "permission-unavailable";
        } else {
          const index = permissionIndex(API.rowsOf(await permissions.json()));
          allowedRoutes = Object.keys(routes).filter((route) =>
            canViewRoute(index, route),
          );
          await expect
            .poll(
              async () =>
                (await page.locator("#workspace h1").count()) +
                (await page
                  .getByText("Belum ada menu yang dapat diakses", {
                    exact: false,
                  })
                  .count()),
            )
            .toBeGreaterThan(0);
          if (needsAccounts(index))
            await expect.poll(() => accountsStatus).not.toBeNull();
          if (accountsStatus !== null) expect(accountsStatus).toBe(200);
          workspace = !allowedRoutes.length
            ? "no-authorized-menu"
            : protectedReads
              ? "authorized-data-loaded"
              : "authorized-no-financial-data";
        }
        expect(errors).toEqual([]);
        const result = {
          scenario: scenario.injectFailure
            ? "simulated-v2-failure-real-v1"
            : scenario.mode,
          apiHost: host,
          attempts,
          savedMode: session.mode,
          permissionsStatus: permissions.status(),
          allowedRoutes,
          workspaceAccess: allowedRoutes.length > 0,
          accountsStatus,
          workspace,
          loginPassed: true,
          guardPassed: true,
          passed: permissions.ok(),
        };
        report.scenarios.push(result);
        console.log(JSON.stringify(result));
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
    report.passed =
      report.scenarios.length === 3 &&
      report.scenarios.every((row) => row.passed);
    fs.writeFileSync(
      path.resolve(__dirname, "../verification/login-permissions-live.json"),
      JSON.stringify(report, null, 2) + "\n",
    );
    if (!report.passed) process.exitCode = 1;
  }
})().catch(() => {
  console.error(
    "Live login verification failed. Check the UI, gateway, API and test credentials; no credentials or tokens were logged.",
  );
  process.exitCode = 1;
});
