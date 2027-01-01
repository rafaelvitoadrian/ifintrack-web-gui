const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
  });
  const p = await browser.newPage({
    viewport: { width: 1500, height: 960 },
    timezoneId: "Asia/Jakarta",
  });
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => console.log("error", e.message));
  p.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url().split("?")[0]);
  });
  try {
    const ui = new URL(process.env.DS_TEST_UI);
    if (!["127.0.0.1", "localhost"].includes(ui.hostname))
      throw new Error("Use a local disposable demo stack");
    await p.goto(ui.href);
    const [email, pass] = [
      process.env.DS_TEST_EMAIL,
      process.env.DS_TEST_PASSWORD,
    ];
    await p.getByPlaceholder("Email atau username").fill(email);
    await p.getByPlaceholder("Masukkan password").fill(pass);
    await p.locator('button[type="submit"]').first().click();
    await p.getByText("Daily Schedule", { exact: true }).first().click();
    await p.getByRole("button", { name: "Aksi event Log iFinTrack" }).click();
    await p.getByRole("menuitem", { name: "Details…" }).click();
    await p.getByRole("button", { name: "Tutup dialog" }).click();
    await p.getByLabel("Gantt chart", { exact: true }).check();
    await p
      .getByRole("region", { name: "Gantt chart Daily Schedule" })
      .waitFor();
    if (process.env.DS_SCREENSHOT)
      await p.screenshot({ path: process.env.DS_SCREENSHOT });
    await p.getByLabel("Gantt chart", { exact: true }).uncheck();
    if (process.env.DS_TEST_TRIGGER === "yes") {
      if (
        (await p
          .getByRole("combobox")
          .first()
          .locator("option:checked")
          .textContent()) !== "iFinTrack demo"
      )
        throw new Error("Select the demo service");
      await p.getByRole("button", { name: "Aksi event Log iFinTrack" }).click();
      await p.getByRole("menuitem", { name: "Trigger", exact: true }).click();
      await p.getByRole("button", { name: "Ya, lanjutkan" }).click();
      await p
        .getByRole("row")
        .filter({ hasText: "Log iFinTrack" })
        .filter({ hasText: "DONE" })
        .first()
        .waitFor();
    }
    console.log("passed");
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
