const { defineConfig } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
module.exports = defineConfig({
  testDir: "./tests/browser",
  timeout: 30000,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5186",
    browserName: "chromium",
    channel:
      process.env.PLAYWRIGHT_CHANNEL ||
      (fs.existsSync(edge) ? "msedge" : undefined),
    viewport: { width: 1600, height: 1080 },
    timezoneId: "Asia/Jakarta",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: `"${process.execPath}" "${path.join(path.dirname(require.resolve("vite/package.json")), "bin/vite.js").replaceAll("\\", "/")}" --host 127.0.0.1 --port 5186 --strictPort`,
    cwd: __dirname,
    url: "http://127.0.0.1:5186",
    reuseExistingServer: true,
  },
});
