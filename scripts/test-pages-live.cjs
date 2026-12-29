const { chromium, expect } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");

(async () => {
  const url =
    process.env.FINTRACK_PAGES_URL || "https://fintrack-new-gen.pages.dev";
  const report = { url, checkedAt: new Date().toISOString(), checks: {} };
  for (const endpoint of [
    "/",
    "/__ping",
    "/__akun/ai/config",
    "/workspace-check",
  ]) {
    const response = await fetch(url + endpoint, {
      signal: AbortSignal.timeout(20000),
    });
    expect(response.status).toBe(200);
    if (endpoint === "/__ping")
      expect(await response.json()).toMatchObject({ ui: "up", mode: "proxy" });
    else if (endpoint === "/__akun/ai/config") {
      const config = await response.json();
      expect(config.enabled).toBe(true);
      expect(config.active.ready).toBe(true);
      report.aiEnabled = config.enabled;
      report.aiReady = config.active.ready;
    } else expect(await response.text()).toContain("IFINTRACK");
    report.checks[endpoint] = response.status;
  }
  const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
  const browser = await chromium.launch({
    headless: true,
    channel:
      process.env.PLAYWRIGHT_CHANNEL ||
      (fs.existsSync(edge) ? "msedge" : undefined),
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 960 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url);
    await expect(page).toHaveTitle("IFINTRACK · Akun Keuangan");
    await expect(page.locator(".fin-login .fin-brand")).toContainText(
      "IFINTRACK",
    );
    expect(
      await page
        .locator(".terminal")
        .evaluate((element) =>
          getComputedStyle(element).getPropertyValue("--brand-primary").trim(),
        ),
    ).toBe("#154734");
    const favicon = await page.request.get(url + "/ifintrack.svg");
    expect(favicon.status()).toBe(200);
    expect(await favicon.text()).toContain("#154734");
    report.brand = "IFINTRACK";
    report.palette = "IFINTRACK.jpeg";
    report.entryScript = await page
      .locator('script[type="module"][src]')
      .getAttribute("src");
    const runtime = await page.evaluate(() => ({
      appMode: window.__AKUN_RUNTIME__?.appMode,
      agentEnabled: window.__AKUN_RUNTIME__?.ai?.agentEnabled,
    }));
    expect(runtime.appMode).toBe("production");
    report.appMode = runtime.appMode;
    report.agentEnabled = !!runtime.agentEnabled;
    await expect(
      page.getByRole("heading", { name: "Selamat datang kembali" }),
    ).toBeVisible();
    await expect(page.getByLabel("Server API", { exact: true })).toHaveValue(
      "http://192.168.100.210:9090",
    );
    await expect(
      page.getByRole("button", { name: "Masuk ke IFINTRACK" }),
    ).toBeVisible();
    expect(errors).toEqual([]);
    report.browser = "passed";
    report.apiDefault = await page
      .getByLabel("Server API", { exact: true })
      .inputValue();
    await expect(page.getByLabel("Versi API", { exact: true })).toHaveValue(
      "v2",
    );
    report.loginDefault = "v2";
    const out = path.resolve(__dirname, "../verification");
    await page.screenshot({
      path: path.join(out, "pages-login.png"),
      fullPage: true,
    });
    fs.writeFileSync(
      path.join(out, "pages-deployment.json"),
      JSON.stringify(report, null, 2) + "\n",
    );
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(report));
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
