const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const { permissionProfiles } = require("./permission-fixture.cjs");
const path = require("node:path");
const screenshots = path.resolve(__dirname, "../../verification");

async function fixture(
  page,
  {
    login = true,
    emptyAccounts = false,
    failTransactions = false,
    loginV2Status = 200,
    loginV1Status = 200,
  } = {},
) {
  const errors = [],
    writes = [];
  const loginAttempts = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-10-18T05:00:00Z"));
  await page.addInitScript(
    ({ login }) => {
      if (sessionStorage.getItem("fixture.seeded")) return;
      sessionStorage.setItem("fixture.seeded", "1");
      localStorage.setItem("akun.token", "old-session-must-survive");
      localStorage.setItem("akun.theme", "dark");
      if (login) {
        localStorage.setItem("fintrack.token", "fixture-token");
        localStorage.setItem("fintrack.identity", "wita@example.test");
        localStorage.setItem("fintrack.host", "http://fixture.invalid");
        localStorage.setItem("fintrack.loginAt", String(Date.now()));
        sessionStorage.setItem(
          "fintrack.tabs",
          JSON.stringify({
            seq: 2,
            activeId: 1,
            tabs: [{ id: 1, route: "dashboard", params: {}, akunId: 1 }],
          }),
        );
      }
    },
    { login },
  );
  const accounts = emptyAccounts
    ? []
    : [
        {
          id: 1,
          name: "Dompet Utama",
          accountNumber: "AKN001",
          saldo: 8560000,
          identRevision: 21,
          identActivationType: 1,
        },
        {
          id: 2,
          name: "Tabungan",
          accountNumber: "AKN002",
          saldo: 5200000,
          identRevision: 22,
          identActivationType: 1,
        },
        {
          id: 3,
          name: "Investasi",
          accountNumber: "AKN003",
          saldo: 3750000,
          identRevision: 23,
          identActivationType: 1,
        },
        {
          id: 4,
          name: "Liburan",
          accountNumber: "AKN004",
          saldo: 1800000,
          identRevision: 24,
          identActivationType: 1,
        },
      ];
  const categories = [
    { id: 10, category_name: "Gaji", category_type: 1 },
    { id: 11, category_name: "Makanan & Minuman", category_type: 2 },
    { id: 12, category_name: "Transportasi", category_type: 2 },
    { id: 13, category_name: "Belanja", category_type: 2 },
    { id: 14, category_name: "Hiburan", category_type: 2 },
    { id: 15, category_name: "Kesehatan", category_type: 2 },
  ];
  const transactions = [
    {
      id: 101,
      name: "Gaji Oktober",
      jenis: 1,
      nominal: 12450000,
      transactionDate: "2026-10-01T08:00:00",
      category: categories[0],
      idAkunKeuangan: 1,
      internalreference: "INT-101",
    },
    ...Array.from({ length: 28 }, (_, index) => ({
      id: 200 + index,
      name: [
        "Makan siang",
        "Perjalanan kantor",
        "Belanja mingguan",
        "Streaming musik",
        "Vitamin bulanan",
      ][index % 5],
      jenis: 2,
      nominal: [85000, 50000, 320000, 65000, 120000][index % 5],
      transactionDate: `2026-${index < 18 ? "10" : "09"}-${String(index < 18 ? index + 1 : index + 1).padStart(2, "0")}T12:00:00`,
      category: categories[1 + (index % 5)],
      idAkunKeuangan: 1,
      internalreference: `INT-${200 + index}`,
    })),
  ];
  let shouldFail = failTransactions;
  await page.route("**/__akun/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      endpoint = url.pathname.replace(/^\/__akun/, "");
    const json = (data, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    if (endpoint.includes("/user/login")) {
      loginAttempts.push(endpoint);
      const status = endpoint.endsWith("loginv2")
        ? loginV2Status
        : loginV1Status;
      return status === 200
        ? json({ token: "fixture-token" })
        : json(
            {
              message:
                status === 401
                  ? "Invalid username or password"
                  : "SessionKernel failed",
            },
            status,
          );
    }
    if (endpoint === "/api/v2/user/fetchAuthorizedPermissionProfiles")
      return json(permissionProfiles());
    if (endpoint === "/api/v1/akunkeuangan") return json({ data: accounts });
    if (/\/akunkeuangan\/\d+$/.test(endpoint))
      return json(
        accounts.find((row) => row.id === Number(endpoint.split("/").at(-1))),
      );
    if (endpoint === "/api/v1/category/lists")
      return json({ data: categories });
    if (endpoint === "/api/v1/transaksikeuangan/lists") {
      if (shouldFail) return json({ message: "Koneksi fixture gagal" }, 503);
      return json({
        data: url.searchParams.get("idAkun") === "1" ? transactions : [],
      });
    }
    if (endpoint === "/api/v1/transaksikeuangan/detail")
      return json({
        data: transactions.find(
          (row) => row.id === Number(url.searchParams.get("idTk")),
        ),
      });
    if (
      endpoint === "/api/v1/transaksikeuangan" &&
      request.method() === "POST"
    ) {
      const body = request.postDataJSON();
      writes.push(body);
      transactions.push({ ...body, id: 999, internalreference: "INT-999" });
      return json(body);
    }
    if (endpoint === "/api/v2/user")
      return json({
        data: [
          { id: 7, email: "wita@example.test", username: "wita", name: "Wita" },
        ],
      });
    if (endpoint === "/dailyschedule/ping") return json({ ready: true });
    if (
      endpoint === "/dailyschedule/business-services" ||
      endpoint === "/dailyschedule/daily-schedule-event-actions" ||
      endpoint === "/event/evententries"
    )
      return json([]);
    if (endpoint === "/dailyschedule/event/scheduled")
      return route.fulfill({
        contentType: "text/plain",
        body: "Name=id;Type=4\tName=name;Type=1\n",
      });
    if (endpoint === "/actuator/health") return json({ status: "UP" });
    if (endpoint === "/api/v1/akunkeuangan/test")
      return route.fulfill({ body: "<string>wita@example.test</string>" });
    return json({ data: [] });
  });
  await page.goto("/");
  return {
    errors,
    writes,
    loginAttempts,
    retry: () => {
      shouldFail = false;
    },
  };
}
const nav = (page, name) =>
  page
    .locator(".fin-shell > .sidebar")
    .getByRole("button", { name, exact: true });
async function noOverflow(page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}

test("login uses a separate session and validates fields", async ({ page }) => {
  const { errors } = await fixture(page, { login: false });
  await expect(page.getByLabel("Versi API", { exact: true })).toHaveCount(0);
  await expect(page).toHaveTitle("IFINTRACK · Keuangan");
  await expect(page.locator(".fin-login .fin-brand")).toContainText(
    "IFINTRACK",
  );
  await expect(
    page.getByRole("heading", { name: "Selamat datang kembali" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Masuk ke IFINTRACK" }).click();
  await expect(
    page.getByText("Isi email / username.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Isi password.", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("akun.token"))).toBe(
    "old-session-must-survive",
  );
  await page.screenshot({
    path: path.join(screenshots, "login-light.png"),
    fullPage: true,
  });
  await page
    .getByLabel("Email / Username", { exact: true })
    .fill("wita@example.test");
  await page.getByLabel("Password", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Masuk ke IFINTRACK" }).click();
  await expect(
    page.getByRole("heading", { name: "Pilih kantong untuk mulai" }),
  ).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("akun.token"))).toBe(
    "old-session-must-survive",
  );
  expect(errors).toEqual([]);
});

test("v2 HTTP 500 stays on login and never falls back",async({page})=>{
 const {errors,loginAttempts}=await fixture(page,{login:false,loginV2Status:500});
 await page.getByLabel('Email / Username',{exact:true}).fill('wita@example.test');
 await page.getByLabel('Password',{exact:true}).fill('fixture-password');
 await page.getByRole('button',{name:'Masuk ke IFINTRACK'}).click();
 await expect(page.getByRole('alert')).toContainText('SessionKernel failed');
 expect(loginAttempts).toEqual(['/api/v1/user/loginv2']);
 expect(await page.evaluate(()=>localStorage.getItem('fintrack.token'))).toBeNull();
 expect(errors).toEqual([]);
});
test("invalid v2 credentials keep login open and focus password",async({page})=>{
 const {errors,loginAttempts}=await fixture(page,{login:false,loginV2Status:401});
 await page.getByLabel('Email / Username',{exact:true}).fill('wita@example.test');
 await page.getByLabel('Password',{exact:true}).fill('wrong-fixture-password');
 await page.getByRole('button',{name:'Masuk ke IFINTRACK'}).click();
 await expect(page.getByRole('alert')).toContainText('Email / username atau password salah');
 await expect(page.getByLabel('Password',{exact:true})).toBeFocused();
 expect(loginAttempts).toEqual(['/api/v1/user/loginv2']);expect(errors).toEqual([]);
});

test("home compares spending, navigates details and preserves old preferences", async ({
  page,
}) => {
  const { errors } = await fixture(page);
  expect(
    await page
      .locator(".terminal")
      .evaluate((element) => getComputedStyle(element).backgroundColor),
  ).toBe("rgb(248, 247, 242)");
  await expect(
    page.getByRole("heading", { name: "Halo, wita!" }),
  ).toBeVisible();
  const totals = page.getByRole("group", { name: "Tren bulan ini" });
  await expect(totals).toContainText("Rp 12.450.000");
  await expect(totals).toContainText("Rp 2.375.000");
  const top = page
    .locator(".panel")
    .filter({ has: page.getByRole("heading", { name: "Pengeluaran teratas" }) });
  await expect(top.locator("button.category-bar").first()).toContainText(
    "Rp 1.280.000",
  );
  await page.screenshot({
    path: path.join(screenshots, "dashboard-light.png"),
    fullPage: true,
  });
  await expect(top).toContainText("Bulan lalu, 1–18 Sep 2026");
  await top.getByRole("button", { name: "Minggu", exact: true }).click();
  await expect(
    top.getByRole("button", { name: "Minggu", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(top).toContainText("Minggu lalu, 5–11 Okt 2026");
  await page.getByRole("button", { name: "Mode gelap", exact: true }).click();
  await expect(page.locator(".terminal")).toHaveAttribute("data-theme", "dark");
  expect(
    await page
      .locator(".terminal")
      .evaluate((element) => getComputedStyle(element).backgroundColor),
  ).toBe("rgb(13, 33, 25)");
  await page.screenshot({
    path: path.join(screenshots, "dashboard-dark.png"),
    fullPage: true,
  });
  expect(await page.evaluate(() => localStorage.getItem("akun.theme"))).toBe(
    "dark",
  );
  await noOverflow(page);
  await page.locator(".fin-transaction-name").first().click();
  await expect(
    page.getByRole("dialog", { name: /Detail transaksi/ }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("transaction form retains API contract and validates before saving", async ({
  page,
}) => {
  const { errors, writes } = await fixture(page);
  await nav(page, "Transaksi").click();
  await page.getByRole("button", { name: /Catat transaksi/i }).click();
  const dialog = page.getByRole("dialog", { name: "Catat Transaksi" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(dialog.getByText("Nama transaksi wajib diisi.")).toBeVisible();
  expect(writes).toHaveLength(0);
  await dialog.getByLabel("Nama transaksi", { exact: true }).fill("Kopi sore");
  await dialog.getByLabel("Jenis", { exact: true }).selectOption("2");
  await dialog.getByLabel("Nominal", { exact: true }).fill("25000");
  await dialog.getByLabel("Kategori", { exact: true }).selectOption("11");
  await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByText("Transaksi berhasil disimpan.", { exact: true }),
  ).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    name: "Kopi sore",
    jenis: 2,
    nominal: 25000,
    category: { id: 11 },
  });
  await page.screenshot({
    path: path.join(screenshots, "transactions-light.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

test("mobile menu traps focus, empty account updates charts, AI drawer opens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { errors } = await fixture(page);
  await expect(
    page.getByRole("heading", { name: "Halo, wita!" }),
  ).toBeVisible();
  await noOverflow(page);
  await page.screenshot({
    path: path.join(screenshots, "dashboard-mobile.png"),
    fullPage: true,
  });
  const amount = page
    .locator(".fin-recent")
    .getByRole("cell", { name: "−Rp 320.000", exact: true })
    .first();
  const bounds = await amount.boundingBox();
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Buka menu", exact: true }).click();
  const menu = page.getByRole("dialog", { name: "Menu navigasi" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "Buka menu", exact: true }),
  ).toBeFocused();
  await page.getByRole("button", { name: /Tabungan AKN002/ }).click();
  await expect(
    page.getByRole("group", { name: "Tren bulan ini" }),
  ).toContainText("Rp 0");
  await expect(
    page.getByText("Transaksi yang Anda catat akan muncul di sini."),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Buka asisten AI", exact: true })
    .click();
  await expect(
    page.getByRole("complementary", { name: "Tanya AI" }),
  ).toContainText("Tebby belum aktif di situs ini.");
  await page.getByRole("button", { name: "Tutup chat", exact: true }).click();
  await noOverflow(page);
  expect(errors).toEqual([]);
});

test("loading failures can be retried and empty account state remains actionable", async ({
  page,
}) => {
  const state = await fixture(page, { failTransactions: true });
  await expect(page.getByRole("alert").first()).toBeVisible();
  state.retry();
  await page.getByRole("button", { name: "Coba lagi", exact: true }).click();
  await expect(page.locator(".fin-balance")).toBeVisible();
  expect(state.errors).toEqual([]);
});

test("an account list with no accounts offers account management", async ({
  page,
}) => {
  const { errors } = await fixture(page, { emptyAccounts: true });
  await expect(
    page.getByRole("heading", { name: "Buat kantong pertama Anda" }),
  ).toBeVisible();
  await expect(
    page.getByText("Kantong menyimpan saldo dan transaksi", { exact: false }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Buat kantong", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Buat kantong" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("all copied routes and independent tabs remain available", async ({
  page,
}) => {
  const { errors } = await fixture(page);
  for (const name of [
    "Kantong",
    "Kategori",
    "Laporan & Analitik",
    "Daily Schedule",
    "Integrasi",
    "Audit Trail",
    "Upload File",
    "Manajemen User",
    "User Roles",
    "Dokumentasi API",
    "Pengaturan",
    "Beranda",
  ]) {
    await nav(page, name).click();
    await expect(page.locator("#workspace")).not.toBeEmpty();
    await expect(nav(page, name)).toHaveAttribute("aria-current", "page");
  }
  await page.keyboard.press("Alt+t");
  await expect(page.getByRole("tab")).toHaveCount(2);
  await expect(
    page.getByRole("heading", { name: "Pilih kantong untuk mulai" }),
  ).toBeVisible();
  const active = page.getByRole("tab", { selected: true });
  await active.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".fin-balance")).toBeVisible();
  await page.getByRole("button", { name: "Tutup tab Beranda" }).last().click();
  await expect(page.getByRole("tab")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("login keeps credentials first, with optional server and password controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const { errors, loginAttempts } = await fixture(page, { login: false });
  const password = page.getByLabel("Password", { exact: true });
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Tampilkan password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Sembunyikan password" }).click();
  await expect(password).toHaveAttribute("type", "password");
  const host = page.getByLabel("Server API", { exact: true });
  await expect(host).toBeHidden();
  await page.getByTitle("Pengaturan server").click();
  await expect(host).toHaveValue("https://api-ifintrack.rafaelvito.online");
  await host.fill("");
  await page.getByTitle("Pengaturan server").click();
  await page.getByRole("button", { name: "Masuk ke IFINTRACK" }).click();
  await expect(host).toBeVisible();
  await expect(page.getByText("Isi alamat server.")).toBeVisible();
  await noOverflow(page);
  expect(loginAttempts).toHaveLength(0);
  expect(errors).toEqual([]);
});

test("dashboard lets users inspect daily values and record without leaving the overview", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { errors, writes } = await fixture(page);
  const chart = page.getByRole("slider", {
    name: "Telusuri tren pengeluaran bulan ini",
  });
  await chart.focus();
  await chart.press("Home");
  await expect(chart).toHaveAttribute("aria-valuetext", /^1 Okt/);
  await chart.press("ArrowRight");
  await expect(page.locator(".chart-reading")).toContainText("2 Okt");
  await chart.press("End");
  await expect(chart).toHaveAttribute("aria-valuetext", /^31 Okt.*rata-rata/);
  await chart.press("Escape");
  await expect(page.locator(".chart-reading")).toHaveCount(0);
  await page.getByRole("button", { name: "Catat transaksi", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Catat Transaksi" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Nama transaksi", { exact: true })).toBeEditable();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("heading", { name: "Halo, wita!" })).toBeVisible();
  await noOverflow(page);
  expect(writes).toHaveLength(0);
  expect(errors).toEqual([]);
});

test("total balance can be hidden and stays hidden", async ({ page }) => {
  const { errors } = await fixture(page);
  const balance = page.getByRole("region", { name: "Saldo dan kantong" });
  await expect(balance).toContainText("Rp 19.310.000");
  await balance.getByRole("button", { name: "Sembunyikan saldo" }).click();
  await expect(balance).not.toContainText(/\d\.\d{3}/);
  await page.reload();
  await expect(balance).toContainText("Rp ••••••");
  await expect(balance).not.toContainText(/\d\.\d{3}/);
  await balance.getByRole("button", { name: "Tampilkan saldo" }).click();
  await expect(balance).toContainText("Rp 19.310.000");
  expect(errors).toEqual([]);
});

test("reports step through periods and open a category from the home screen", async ({
  page,
}) => {
  const { errors } = await fixture(page);
  await page
    .locator("button.category-bar")
    .filter({ hasText: "Belanja" })
    .click();
  await expect(page.getByRole("heading", { name: "Belanja", exact: true })).toBeVisible();
  await expect(page.locator(".report-lead")).toContainText("Rp 1.280.000");
  await expect(
    page
      .getByRole("table", { name: "Transaksi Belanja" })
      .getByRole("button", { name: "Belanja mingguan" }),
  ).toHaveCount(4);
  const back = page.getByRole("button", { name: "Semua kategori" });
  await expect(back).toBeFocused();
  await back.click();
  const sections = page.getByRole("group", { name: "Bagian laporan" });
  await sections.getByRole("button", { name: "Ringkasan" }).click();
  const metrics = page.locator(".metrics");
  await expect(metrics).toContainText("12.450.000");
  await expect(
    page.getByRole("button", { name: "Bulan berikutnya" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Bulan sebelumnya" }).click();
  await expect(page.getByRole("status").first()).toHaveText("September 2026");
  await expect(metrics).not.toContainText("12.450.000");
  await page.getByRole("button", { name: "Bulan ini", exact: true }).click();
  await expect(metrics).toContainText("12.450.000");
  await page
    .getByLabel("Rentang", { exact: true })
    .selectOption({ label: "Pilih tanggal" });
  await expect(page.getByLabel("Dari tanggal").first()).toBeVisible();
  await sections.getByRole("button", { name: "Tren" }).click();
  await page.getByLabel("Yang dilihat").selectOption("net");
  const chart = page.getByRole("slider", { name: "Telusuri tren selisih" });
  await expect(chart).toHaveAttribute("aria-valuetext", /Oktober|Okt 2026/);
  await page.getByLabel("Yang dilihat").selectOption("balance");
  await expect(page.getByText("belum mengirim saldo")).toBeVisible();
  expect(errors).toEqual([]);
});

test("workspace filters update balances and report sections without changing accounts", async ({
  page,
}) => {
  const { errors } = await fixture(page);
  await nav(page, "Transaksi").click();
  const rows = page.locator(".entry-list tbody tr");
  await expect(rows).toHaveCount(29);
  await page.getByLabel("Filter jenis").selectOption("2");
  await expect(rows).toHaveCount(28);
  await expect(page.locator(".ledger-summary")).not.toContainText("12.450.000");
  await page.getByLabel("Urutan transaksi").selectOption("oldest");
  await expect(rows.first()).toContainText("INT-218");
  await page.getByRole("button", { name: "Hapus filter" }).click();
  await expect(page.locator(".ledger-summary")).toContainText("8.795.000");
  await nav(page, "Laporan & Analitik").click();
  await page
    .getByRole("group", { name: "Bagian laporan" })
    .getByRole("button", { name: "Transaksi" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Transaksi pengeluaran" }),
  ).toBeVisible();
  await expect(page.getByText("Gaji Oktober")).toBeVisible();
  expect(errors).toEqual([]);
});

test("mobile shortcuts keep transaction actions reachable and AI prompts editable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.addInitScript(() => {
    let runtime;
    Object.defineProperty(window, "__AKUN_RUNTIME__", {
      configurable: true,
      get: () => runtime,
      set: (value) => {
        runtime = { ...value, ai: { agentEnabled: true } };
      },
    });
  });
  const { errors, writes } = await fixture(page);
  await page.route("**/__akun/agent/threads**", (route) =>
    route.fulfill({
      json: route.request().url().endsWith("/threads")
        ? { threads: [{ id: "t1", title: "Percakapan" }] }
        : { messages: [] },
    }),
  );
  const dock = page.getByRole("navigation", { name: "Akses cepat" });
  await dock.getByRole("button", { name: "Transaksi" }).click();
  const row = page.locator(".entry-list tbody tr").first();
  await expect(row).toContainText("320.000");
  for (const item of [
    row.locator(".money"),
    row.locator(".row-link"),
  ]) {
    await expect(item).toBeVisible();
    const bounds = await item.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  }
  await noOverflow(page);
  await dock.getByRole("button", { name: "Kantong" }).click();
  await expect(page.locator(".wallet-total")).toContainText("19.310.000");
  await page.getByRole("button", { name: "Buka asisten AI" }).click();
  await page.locator(".chat-starters button").first().click();
  await expect(page.locator(".ai-drawer textarea")).toHaveValue(
    /Bandingkan pengeluaran/,
  );
  await expect(page.locator(".ai-drawer textarea")).toBeFocused();
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("API documentation supports method filter, empty search and expandable details", async ({
  page,
}) => {
  const { errors } = await fixture(page);
  await nav(page, "Dokumentasi API").click();
  await page.getByLabel("Metode HTTP").selectOption("GET");
  await expect(
    page.locator(".endpoint [data-method]:not([data-method='GET'])"),
  ).toHaveCount(0);
  const first = page.locator(".endpoint").first();
  await first.locator("summary").first().click();
  await expect(first.locator(".endpoint-detail")).toBeVisible();
  await page.getByLabel("Cari endpoint").fill("no-such-endpoint-here");
  await expect(page.getByText("Tidak ada endpoint yang cocok.")).toBeVisible();
  await page.getByRole("button", { name: "Hapus filter" }).click();
  await expect(page.locator(".endpoint").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("a transaction is deleted only after confirmation", async ({ page }) => {
  const { errors } = await fixture(page);
  const deleted = [];
  await page.route("**/__akun/api/v1/transaksikeuangan/*", (route) => {
    if (route.request().method() !== "DELETE") return route.fallback();
    deleted.push(new URL(route.request().url()).pathname.split("/").at(-1));
    return route.fulfill({ json: true });
  });
  await page
    .locator("aside nav")
    .getByRole("button", { name: "Transaksi", exact: true })
    .click();
  const open = async () => {
    await page
      .getByRole("button", { name: "Detail", exact: true })
      .first()
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Hapus", exact: true })
      .click();
  };
  const confirmation = page.getByRole("dialog", { name: "Hapus transaksi" });
  await open();
  await confirmation.getByRole("button", { name: "Batal" }).click();
  expect(deleted).toEqual([]);
  await open();
  await confirmation.getByRole("button", { name: "Hapus", exact: true }).click();
  await expect(page.locator(".toast")).toContainText("dihapus");
  expect(deleted).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("users change their own password from the profile and sign in again", async ({
  page,
}) => {
  const { errors } = await fixture(page);
  const bodies = [];
  await page.route("**/__akun/api/v1/akunkeuangan/test", (route) =>
    route.fulfill({ json: "ok", headers: { "X-User-Id": "7" } }),
  );
  await page.route("**/__akun/api/v2/user/change-password", (route) => {
    bodies.push(route.request().postDataJSON());
    return route.fulfill({ json: true });
  });
  await page.getByRole("button", { name: /^Profil / }).click();
  await page.getByRole("button", { name: "Ganti password" }).click();
  const dialog = page.getByRole("dialog", { name: "Ganti password" });
  const submit = dialog.getByRole("button", { name: "Ganti password" });
  await dialog.getByLabel("Password saat ini").fill("password-lama");
  await dialog.getByLabel("Password baru", { exact: true }).fill("password-baru-1");
  await dialog.getByLabel("Ulangi password baru").fill("password-baru-2");
  await submit.click();
  await expect(dialog.getByRole("alert")).toContainText("isian yang sama");
  expect(bodies).toEqual([]);
  await dialog.getByLabel("Ulangi password baru").fill("password-baru-1");
  await submit.click();
  await expect(page.locator(".toast")).toContainText("Password diganti");
  await expect(page.locator(".login-card")).toBeVisible();
  expect(bodies).toEqual([
    {
      identUser: 7,
      newPassword: "password-baru-1",
      currentPassword: "password-lama",
    },
  ]);
  expect(errors).toEqual([]);
});

const pages = [
  "dashboard",
  "transaksi",
  "akun",
  "kategori",
  "report",
  "dailyschedule",
  "audit",
  "users",
  "userroles",
  "pengaturan",
];

async function openPage(page, route) {
  await page.evaluate((route) => {
    sessionStorage.setItem(
      "fintrack.tabs",
      JSON.stringify({
        seq: 2,
        activeId: 1,
        tabs: [{ id: 1, route, params: {}, akunId: 1 }],
      }),
    );
  }, route);
  await page.reload();
  await expect(page.locator("main h1").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
}

for (const [name, viewport] of Object.entries({
  "narrow phone": { width: 320, height: 640 },
  "phone held sideways": { width: 844, height: 390 },
  tablet: { width: 768, height: 1024 },
})) {
  test(`every page fits a ${name} with full-size touch targets`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await fixture(page);
    await page.goto("/");
    for (const route of pages) {
      await openPage(page, route);
      const problems = await page.evaluate(() => {
        const found = [];
        if (document.documentElement.scrollWidth > innerWidth)
          found.push(`page is ${document.documentElement.scrollWidth}px wide`);
        const title = document.querySelector("main h1").getBoundingClientRect();
        for (const button of document.querySelectorAll("main .button")) {
          if (!button.checkVisibility()) continue;
          const box = button.getBoundingClientRect();
          const label = button.ariaLabel || button.textContent;
          if (box.height < 44) found.push(`${label}: ${box.height}px high`);
          if (button.scrollWidth > button.clientWidth + 1)
            found.push(`${label}: text is cut off`);
          if (
            box.left < title.right &&
            box.right > title.left &&
            box.top < title.bottom &&
            box.bottom > title.top
          )
            found.push(`${label}: covers the title`);
        }
        return found;
      });
      expect(problems, route).toEqual([]);
    }
  });
}

test("buttons share one height and each page has one main action", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await fixture(page);
  await page.goto("/");
  for (const route of pages) {
    await openPage(page, route);
    const head = await page
      .locator(":is(.page-head, .fin-welcome) .button:visible")
      .evaluateAll((buttons) => buttons.map((button) => button.offsetHeight));
    expect(new Set(head).size, route).toBeLessThanOrEqual(1);
    expect(
      await page.locator("main .button.primary:visible").count(),
      route,
    ).toBeLessThanOrEqual(1);
  }
});

test("on a phone the whole row opens the record", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page);
  await page.goto("/");
  await openPage(page, "transaksi");
  const row = page.locator("tbody tr").first();
  await row.scrollIntoViewIfNeeded();
  const box = await row.boundingBox();
  await page.mouse.click(box.x + box.width - 20, box.y + box.height / 2);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Edit" })).toBeVisible();
});

test("the date picker shows all seven days on a narrow phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await fixture(page);
  await page.goto("/");
  await openPage(page, "report");
  await page.getByLabel("Rentang", { exact: true }).selectOption("custom");
  await page.locator(".date-trigger").first().click();
  const picker = page.locator(".date-popover:popover-open");
  await expect(picker).toBeVisible();
  expect(
    await picker.evaluate((node) => node.scrollWidth - node.clientWidth),
  ).toBeLessThanOrEqual(0);
  await expect(picker.locator(".rdp-weekday")).toHaveCount(7);
});
