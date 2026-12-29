const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const {
  permissionProfiles: authorizedProfiles,
} = require("./permission-fixture.cjs");

async function setup(
  page,
  {
    login = true,
    account = 1,
    scheduleDown = false,
    rejectPassword = false,
    production = false,
    toolChat = false,
    emptyAccounts = false,
    vision = false,
    failChat = false,
    userFailOnce = false,
  } = {},
) {
  const requests = [];
  const runtimeErrors = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /React|unique.*key|validateDOMNesting/i.test(message.text())
    )
      runtimeErrors.push(message.text());
  });
  await page.addInitScript(
    ({ login, account, production }) => {
      if (production) {
        let runtime;
        Object.defineProperty(window, "__AKUN_RUNTIME__", {
          get: () => runtime,
          set: (value) => {
            runtime = { ...value, appMode: "production" };
          },
        });
      }
      if (sessionStorage.getItem("fixture.seeded")) return;
      sessionStorage.setItem("fixture.seeded", "1");
      if (login) {
        localStorage.setItem("fintrack.token", "test-token");
        localStorage.setItem("fintrack.identity", "test@example.com");
        localStorage.setItem("fintrack.loginAt", String(Date.now()));
        localStorage.setItem("fintrack.host", "http://fixture.invalid");
      }
      sessionStorage.setItem(
        "fintrack.tabs",
        JSON.stringify({
          seq: 2,
          tabs: [{ id: 1, route: "dashboard", params: {}, akunId: account }],
          activeId: 1,
        }),
      );
    },
    { login, account, production },
  );
  const accounts = [
    {
      id: 1,
      name: "Tabungan Utama",
      accountNumber: "AKN001",
      saldo: 12500000,
      description: "Rekening pribadi",
      identRevision: 21,
      identActivationType: 1,
    },
    {
      id: 2,
      name: "Tabungan Utama",
      accountNumber: "AKN002",
      saldo: 3000000,
      identRevision: 22,
    },
  ];
  const categories = [
    { id: 10, category_name: "Gaji", category_type: 1 },
    { id: 11, category_name: "Belanja", category_type: 2 },
    { id: 12, category_name: "Belanja", category_type: 2 },
  ];
  const roles = [
    {
      identUserRole: 17,
      shortname: "Operator",
      name: "Operator",
      description: "Operasional",
      activationStatus: "Active",
      userRoleFunctions: [],
    },
  ];
  const permissionFunctions = [
    {
      function: {
        identFunction: 31,
        functionName: "AccountGroup",
        description: "Configure account groups",
        authLevel: { identAuthLevel: 8, authLevelName: "Dual" },
      },
      accessLevel: { identAccessLevel: 2 },
    },
    {
      function: {
        identFunction: 32,
        functionName: "AuditTrail",
        description: "View audit trail",
        authLevel: { identAuthLevel: 9 },
      },
      accessLevel: { identAccessLevel: 2 },
    },
  ];
  const permissionProfiles = [
    { identPermissionProfile: 60, name: "AKN/tester", userRoles: [roles[0]] },
    {
      identPermissionProfile: 62,
      name: "Shared Operations",
      userRoles: [roles[0]],
    },
  ];
  let nextProfileId = 61;
  const materializeProfile = (ref, userId) => {
    const stored = permissionProfiles.find(
      (profile) =>
        profile.identPermissionProfile === ref.identPermissionProfile,
    );
    if (
      ref.identPermissionProfile === 0 ||
      (ref.userAccount && ref.userRoles)
    ) {
      while (
        permissionProfiles.some(
          (profile) => profile.identPermissionProfile === nextProfileId,
        )
      )
        nextProfileId++;
      const profile = {
        ...stored,
        ...ref,
        identPermissionProfile: nextProfileId++,
        individual: true,
        userAccount: { ident: 0, lifecycleEntity: { identEntity: userId } },
        userRoles: ref.userRoles.map((role) =>
          roles.find((item) => item.identUserRole === role.identUserRole),
        ),
      };
      permissionProfiles.push(profile);
      return profile;
    }
    return stored;
  };
  let users = [
    {
      ident: 0,
      name: "Test User",
      username: "tester",
      email: "test@example.com",
      lifecycleEntity: {
        identEntity: 7,
        identRevision: 31,
        activationType: { identActivationType: 1 },
      },
      permissionProfiles: [permissionProfiles[0]],
    },
  ];
  let userPosts = 0;
  let savedProfileRoles = [];
  if (emptyAccounts) accounts.length = 0;
  let transactions = [
    {
      id: 101,
      name: "Gaji Oktober",
      jenis: 1,
      nominal: 15000000,
      transactionDate: "2026-10-01T08:00:00",
      category: categories[0],
      internalreference: "INT-101",
      externalreference: "EXT-101",
      idAkunKeuangan: 1,
    },
    {
      id: 102,
      name: "Belanja mingguan",
      jenis: 2,
      nominal: 1250000,
      transactionDate: "2026-10-16T15:30:00",
      category: categories[1],
      idAkunKeuangan: 1,
    },
    {
      id: 103,
      name: "Transportasi",
      jenis: 2,
      nominal: 450000,
      transactionDate: "2026-09-16T09:30:00",
      category: categories[1],
      idAkunKeuangan: 1,
    },
    {
      id: 104,
      name: "Gaji September",
      jenis: 1,
      nominal: 14000000,
      transactionDate: "2026-09-01T08:00:00",
      category: categories[0],
      idAkunKeuangan: 1,
    },
  ];
  await page.route("**/__akun/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/__akun/, "");
    const method = request.method();
    let body = null;
    try {
      body = request.postDataJSON();
    } catch {
      body = request.postData();
    }
    requests.push({
      path,
      method,
      body,
      query: url.searchParams.toString(),
      headers: request.headers(),
    });
    const json = (data, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    if (path.includes("/user/login")) {
      if (
        rejectPassword &&
        String(request.postData()).includes("password=wrong-secret")
      )
        return json({ response: "Invalid user name/password" }, 400);
      return json({ token: "test-token" });
    }
    if (path === "/api/v1/akunkeuangan")
      return json(
        method === "GET"
          ? { data: accounts }
          : { ...accounts[0], ...body, identRevision: 99 },
      );
    if (/\/akunkeuangan\/\d+$/.test(path))
      return json(
        accounts.find((row) => row.id === Number(path.split("/").at(-1))),
      );
    if (path === "/api/v1/akunkeuangan/test")
      return route.fulfill({ body: "<string>test@example.com</string>" });
    if (path === "/api/v1/category/lists") return json({ data: categories });
    if (path === "/api/v1/category/detail")
      return json(
        categories.find(
          (row) => row.id === Number(url.searchParams.get("idC")),
        ),
      );
    if (path === "/api/v1/category") return json(body);
    if (path === "/api/v1/transaksikeuangan/lists")
      return json({
        data: url.searchParams.get("idAkun") === "2" ? [] : transactions,
      });
    if (path === "/api/v1/transaksikeuangan/detail")
      return json({
        data: transactions.find(
          (row) => row.id === Number(url.searchParams.get("idTk")),
        ),
      });
    if (path === "/api/v1/transaksikeuangan") {
      if (method === "POST")
        transactions.push({ ...body, id: 105, internalreference: "INT-105" });
      else
        transactions = transactions.map((row) =>
          row.id === body.id ? { ...row, ...body } : row,
        );
      return json(body);
    }
    if (path === "/api/v2/user") {
      if (method === "GET") return json(users);
      if (method === "POST") {
        if (userFailOnce && ++userPosts === 1)
          return json(
            { message: "Nama ditolak untuk percobaan pertama." },
            400,
          );
        const user = {
          ...body,
          password: undefined,
          ident: 0,
          lifecycleEntity: {
            ...body.lifecycleEntity,
            identEntity: 8,
            identRevision: 32,
          },
          permissionProfiles: body.permissionProfiles.map((ref) =>
            materializeProfile(ref, 8),
          ),
        };
        users.push(user);
        return json({ id: 8 });
      }
      const index = users.findIndex(
        (user) =>
          user.lifecycleEntity.identEntity === body.lifecycleEntity.identEntity,
      );
      users[index] = {
        ...users[index],
        ...body,
        lifecycleEntity: {
          ...body.lifecycleEntity,
          identRevision: (body.lifecycleEntity.identRevision || 31) + 1,
        },
        permissionProfiles: body.permissionProfiles.map((ref) =>
          materializeProfile(ref, body.lifecycleEntity.identEntity),
        ),
      };
      return json(users[index]);
    }
    if (path.startsWith("/api/v2/user/getUserRoles/")) {
      const pattern = decodeURIComponent(path.split("/").at(-1))
        .replaceAll("*", "")
        .toLowerCase();
      return json(
        roles.filter((role) => role.shortname.toLowerCase().includes(pattern)),
      );
    }
    if (path === "/api/v2/user/fetchUserRoles") return json(roles);
    if (path === "/api/v2/user/getAuthLevels")
      return json([
        { identAuthLevel: 8, authLevelName: "Dual authorization" },
        { identAuthLevel: 9, authLevelName: "Single authorization" },
      ]);
    if (path === "/api/v2/user/getAccessLevels")
      return json([
        { identAccessLevel: 2, accessLevelName: "View" },
        { identAccessLevel: 3, accessLevelName: "Initiate" },
        { identAccessLevel: 4, accessLevelName: "Approve" },
      ]);
    if (path === "/api/v2/user/getAllPermissionFunctions")
      return json(permissionFunctions);
    if (path === "/api/v2/user/fetchAuthorizedPermissionProfiles")
      return json([...permissionProfiles, ...authorizedProfiles()]);
    if (
      path === "/api/v2/user/create-permission-profile" ||
      path === "/api/v2/user/update-permission-profile"
    ) {
      const form = new URLSearchParams(request.postData());
      savedProfileRoles = roles.filter((role) =>
        [...form.entries()].some(
          ([key, value]) =>
            key.endsWith(".identUserRole") &&
            Number(value) === role.identUserRole,
        ),
      );
      const profile = {
        identPermissionProfile:
          Number(form.get("identPermissionProfile")) || 61,
        name: form.get("name"),
        userRoles: savedProfileRoles,
      };
      const index = permissionProfiles.findIndex(
        (item) =>
          item.identPermissionProfile === profile.identPermissionProfile,
      );
      if (index >= 0) permissionProfiles[index] = profile;
      else permissionProfiles.push(profile);
      users = users.map((user) => ({
        ...user,
        permissionProfiles: user.permissionProfiles.map((item) =>
          item.identPermissionProfile === profile.identPermissionProfile
            ? profile
            : item,
        ),
      }));
      return json(profile);
    }
    if (
      path === "/api/v2/user/create-user-role" ||
      path === "/api/v2/user/update-user-role"
    ) {
      const expectedMethod = path.endsWith("/update-user-role")
        ? "PUT"
        : "POST";
      if (method !== expectedMethod)
        return route.fulfill({
          status: 405,
          headers: { Allow: expectedMethod },
          contentType: "application/json",
          body: JSON.stringify({ message: "Method Not Allowed" }),
        });
      const form = new URLSearchParams(request.postData());
      const role = {
        identUserRole: Number(form.get("identUserRole")) || 18,
        shortname: form.get("shortname"),
        name: form.get("name"),
        description: form.get("description"),
        activationStatus: form.get("activationStatus"),
        applicableForPOA: form.get("applicableForPOA") === "true",
        userRoleFunctions: permissionFunctions
          .filter((fn) =>
            [...form.entries()].some(
              ([key, value]) =>
                key.endsWith(".function.identFunction") &&
                Number(value) === fn.function.identFunction,
            ),
          )
          .map((fn, index) => ({
            ...fn,
            accessLevel: {
              identAccessLevel: Number(
                form.get(
                  `userRoleFunctions[${index}].accessLevel.identAccessLevel`,
                ),
              ),
            },
          })),
      };
      const index = roles.findIndex(
        (item) => item.identUserRole === role.identUserRole,
      );
      if (index >= 0) roles[index] = role;
      else roles.push(role);
      return json(role);
    }
    if (path === "/api/v2/user/change-password")
      return json({ id: body.identUser });
    if (/\/api\/v2\/user\/\d+$/.test(path))
      return json({
        ...users.find(
          (user) =>
            user.lifecycleEntity.identEntity === Number(path.split("/").at(-1)),
        ),
        revisionState: { ready: true },
        revisionEffectiveFrom: "2026-01-01",
      });
    if (path === "/dailyschedule/ping")
      return json(
        scheduleDown
          ? { message: "Fixture service unavailable" }
          : { ready: true },
        scheduleDown ? 503 : 200,
      );
    if (path === "/dailyschedule/business-services")
      return json([
        { id: 1, displayName: "Core CSD service" },
        { id: 2, displayName: "Other service" },
      ]);
    if (path === "/dailyschedule/daily-schedule-event-actions")
      return json([{ id: 7, beanName: "settle", needsConfirmation: true }]);
    if (path === "/dailyschedule/event/scheduled")
      return route.fulfill({
        contentType: "text/plain",
        body: "Name=id;Type=4\tName=name;Type=1\tName=status;Type=1\tName=business_service;Type=4\tName=scheduled_time;Type=2\tName=scheduleddatetime;Type=2\tName=hasdependencies;Type=4\n1\tSettlement\tAWAITING_TRIGGER\t1\t2026-10-16T02:00Z\t2026-10-16 09:00\t1\n2\tEnd of day\tDONE\t1\t2026-10-16T03:00Z\t2026-10-16 10:00\t0\n3\tOther service job\tDONE\t2\t2026-10-16T03:00Z\t2026-10-16 10:00\t0",
      });
    if (/\/dailyschedule\/scheduledEvent\/\d+$/.test(path))
      return json({
        id: Number(path.split("/").at(-1)),
        name: "Settlement",
        immutableField: "preserve",
        scheduledTime: "2026-10-16T02:00Z",
      });
    if (path.startsWith("/dailyschedule/scheduledEvent/"))
      return json({ ok: true });
    if (path === "/api/v1/integration") return json({ size: "2" });
    if (path === "/event/evententries")
      return json(
        url.searchParams.get("eventId") === "empty"
          ? []
          : [{ id: 1, message: "Updated" }],
      );
    if (path.startsWith("/fileupload/"))
      return json({ filename: "fixture.txt" });
    if (path === "/actuator/health") return json({ status: "UP" });
    if (path === "/ai/config")
      return json({
        enabled: true,
        vision: { enabled: vision, model: vision ? "vision-fixture" : null },
        provider: "fixture",
        active: {
          label: "Fixture",
          model: "test-model",
          keySet: true,
          ready: true,
          missing: [],
        },
      });
    if (path === "/ai/mcp") {
      if (body.method === "notifications/initialized")
        return route.fulfill({ status: 202, body: "" });
      const reply = (result) => json({ jsonrpc: "2.0", id: body.id, result });
      if (body.method === "initialize")
        return reply({
          protocolVersion: "2025-11-25",
          capabilities: { tools: {} },
          serverInfo: { name: "fixture", version: "1" },
        });
      if (body.params.name === "prepare_action") {
        const action = body.params.arguments;
        return reply({
          structuredContent: {
            tool: action.tool,
            title:
              action.tool === "create_account"
                ? "Buat akun keuangan"
                : action.tool === "update_transaction"
                  ? "Edit transaksi"
                  : action.tool === "create_transaction"
                    ? "Buat transaksi"
                    : "Buat kategori",
            arguments: action.arguments,
            fingerprint: "fixture-fingerprint",
            expiresAt: Date.now() + 900000,
            entries: [
              ["Nama", action.arguments.name || "Makan siang"],
              [
                "Rekening",
                action.arguments.accountId === 2 ? "Rekening kedua" : "Kas",
              ],
            ],
            previous:
              action.tool === "update_transaction"
                ? [["Nominal", "Rp 25.000"]]
                : [],
            scope: `${action.tool}:${action.arguments.accountId || "new"}`,
            scopeLabel: "tindakan ini pada rekening yang dipilih",
          },
        });
      }
      if (body.params.arguments?.name?.includes("Gagal"))
        return reply({
          isError: true,
          content: [{ type: "text", text: "Nama kategori ditolak backend." }],
        });
      return reply({
        structuredContent: { ok: true, message: "Tindakan berhasil disimpan." },
      });
    }
    if (path === "/ai/chat" && failChat)
      return json(
        {
          error:
            "Provider harus mengembalikan JSON berisi answer dan actions. PRIVATE-TRACE",
          traceId: "trace-test",
        },
        502,
      );
    if (path === "/ai/chat" && toolChat) {
      const question = body.question;
      const action = /akun baru/i.test(question)
        ? {
            tool: "create_account",
            arguments: { name: "Kas Baru", accountType: 1 },
          }
        : body.content?.some((part) => part.type === "image") ||
            /catat pengeluaran/i.test(question)
          ? {
              tool: "create_transaction",
              arguments: {
                accountId: body.receiptAccountId || 1,
                name: "Belanja",
                amount: 25000,
                type: 2,
                date: "2026-10-18T12:00:00",
              },
            }
          : /edit transaksi/i.test(question)
            ? {
                tool: "update_transaction",
                arguments: { accountId: 1, transactionId: 102, amount: 35000 },
              }
            : {
                tool: "create_category",
                arguments: {
                  accountId: /rekening kedua/i.test(question) ? 2 : 1,
                  name: question.slice(0, 100),
                  type: 2,
                },
              };
      return json({
        answer: "Saya siapkan usulan berikut untuk Anda.",
        actions: [action],
        stats: { total: 0, partial: true, contextOnly: !!body.toolContextOnly },
        accounts,
      });
    }
    if (path === "/ai/chat")
      return json({
        answer:
          "**Ringkasan**\n\n| Rekening | Keluar |\n|---|---|\n| Utama | Rp 1.250.000 |\n\n<script>alert(1)</script>",
        provider: "fixture",
        model: "test-model",
        stats: { rowsSent: 4, expense: 1250000 },
        accounts,
      });
    return json({ message: `Unmocked ${method} ${path}` }, 500);
  });
  await page.goto("/");
  return { requests, runtimeErrors, roles };
}
const nav = (page, name) =>
  page
    .getByRole("navigation", { name: "Navigasi utama" })
    .getByRole("button", { name, exact: true })
    .click();

async function fillNewUser(page) {
  await nav(page, "Manajemen User");
  await page.getByRole("button", { name: "+ Tambah user" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nama", { exact: true }).fill("User Baru");
  await dialog.getByLabel("Username", { exact: true }).fill("new-user");
  await dialog
    .getByLabel("Email", { exact: true })
    .fill("new-user@example.test");
  await dialog
    .getByLabel("Password", { exact: true })
    .fill("fixture-new-secret");
  await dialog
    .getByLabel("Retype password", { exact: true })
    .fill("fixture-new-secret");
  await page.screenshot({
    path: "test-results/users-wizard-details-desktop.png",
  });
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  await dialog.getByLabel("Cari short name role").fill("Operator");
  await dialog.getByRole("button", { name: "Cari role", exact: true }).click();
  await dialog
    .getByRole("checkbox", { name: "Pilih role Operator", exact: true })
    .check();
  return dialog;
}

test("new user creates an individual profile atomically inside the JSON user request", async ({
  page,
}) => {
  const { requests, runtimeErrors } = await setup(page);
  const dialog = await fillNewUser(page);
  await dialog
    .getByRole("button", { name: "Finish", exact: true })
    .evaluate((button) => {
      button.click();
      button.click();
    });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("cell", { name: "new-user@example.test", exact: true }),
  ).toBeVisible();
  const profile = requests.filter((request) =>
    request.path.endsWith("/create-permission-profile"),
  );
  const users = requests.filter(
    (request) => request.path === "/api/v2/user" && request.method === "POST",
  );
  expect(profile).toHaveLength(0);
  expect(users).toHaveLength(1);
  expect(users[0].body.permissionProfiles[0].identPermissionProfile).toBe(0);
  expect(users[0].body.permissionProfiles[0].name).toBe("AKN/NEW-USER");
  expect(users[0].body.permissionProfiles[0].userRoles[0].identUserRole).toBe(
    17,
  );
  expect(requests.filter((request) => request.method === "PUT")).toHaveLength(
    0,
  );
  expect(runtimeErrors).toEqual([]);
});

test("user validation failure leaves populated fields editable without creating an orphan profile", async ({
  page,
}) => {
  const { requests, runtimeErrors } = await setup(page, { userFailOnce: true });
  const dialog = await fillNewUser(page);
  await dialog.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Nama ditolak");
  await dialog.getByRole("tab", { name: "Details", exact: true }).click();
  await expect(
    dialog.getByLabel("Username", { exact: true }),
  ).not.toHaveAttribute("readonly", "");
  await dialog.getByLabel("Nama", { exact: true }).fill("Nama diperbaiki");
  await dialog.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(
    requests.filter((request) =>
      request.path.endsWith("/create-permission-profile"),
    ),
  ).toHaveLength(0);
  expect(
    requests.filter(
      (request) => request.path === "/api/v2/user" && request.method === "POST",
    ),
  ).toHaveLength(2);
  expect(runtimeErrors).toEqual([]);
});

test("user edit preserves profile references and password changes use the dedicated endpoint", async ({
  page,
}) => {
  const { requests, runtimeErrors } = await setup(page);
  await nav(page, "Manajemen User");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Nama", { exact: true })
    .fill("Nama diperbarui");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Simpan", exact: true })
    .click();
  await page.getByRole("button", { name: "Ya, simpan", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const update = requests.find(
    (request) => request.path === "/api/v2/user" && request.method === "PUT",
  );
  expect(update.body.permissionProfiles).toEqual([
    { identPermissionProfile: 60 },
  ]);
  expect(update.body.password).toBeUndefined();
  expect(update.body.lifecycleEntity.identEntity).toBe(7);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Password saat ini", { exact: true })
    .fill("fixture-current-secret");
  await dialog
    .getByLabel("Password baru", { exact: true })
    .fill("fixture-new-secret");
  await dialog
    .getByLabel("Ulangi password baru", { exact: true })
    .fill("different");
  await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Konfirmasi password tidak sama",
  );
  expect(
    requests.filter((request) => request.path.endsWith("/change-password")),
  ).toHaveLength(0);
  await dialog
    .getByLabel("Ulangi password baru", { exact: true })
    .fill("fixture-new-secret");
  await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
  await page.getByRole("button", { name: "Ya, simpan", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const changed = requests.find((request) =>
    request.path.endsWith("/change-password"),
  );
  expect(changed.body).toEqual({
    identUser: 7,
    newPassword: "fixture-new-secret",
    currentPassword: "fixture-current-secret",
  });
  await expect(
    page.getByRole("heading", { name: "Selamat datang kembali" }),
  ).toBeVisible();
  await page.locator(".login-connection summary").click();
  await expect(page.getByLabel("Server API", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("fintrack.token")),
  ).toBeNull();
  const verified = requests.find(
    (request) => request.path === "/api/v1/user/loginv2",
  );
  expect(verified).toBeTruthy();
  expect(
    requests.filter(
      (request) => request.path === "/api/v2/user" && request.method === "PUT",
    ),
  ).toHaveLength(1);
  expect(runtimeErrors).toEqual([]);
});

test("Users reference wizard validates passwords, supports tabs by keyboard, and stays readable on mobile", async ({
  page,
}) => {
  const { requests, runtimeErrors } = await setup(page);
  await nav(page, "Manajemen User");
  await page.getByRole("button", { name: "+ Tambah user" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nama", { exact: true }).fill("User Baru");
  await dialog.getByLabel("Username", { exact: true }).fill("new-user");
  await dialog
    .getByLabel("Email", { exact: true })
    .fill("new-user@example.test");
  await dialog
    .getByLabel("Password", { exact: true })
    .fill("fixture-new-secret");
  await dialog.getByLabel("Retype password", { exact: true }).fill("different");
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Konfirmasi password tidak sama",
  );
  expect(requests.some((request) => request.method === "POST")).toBe(false);
  await dialog
    .getByLabel("Retype password", { exact: true })
    .fill("fixture-new-secret");
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  await expect(
    dialog.getByRole("tab", { name: "Permission profiles", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.screenshot({
    path: "test-results/users-wizard-profiles-desktop.png",
  });
  await dialog
    .getByRole("tab", { name: "Permission profiles", exact: true })
    .focus();
  await page.keyboard.press("End");
  await expect(
    dialog.getByRole("tab", { name: "Roles", exact: true }),
  ).toBeFocused();
  await expect(
    dialog.getByRole("checkbox", { name: "Pilih role Operator", exact: true }),
  ).toBeVisible();
  for (const tab of [
    "Details",
    "Permission profiles",
    "Permission profile",
    "Roles",
  ]) {
    await page.setViewportSize({ width: 390, height: 844 });
    await dialog.getByRole("tab", { name: tab, exact: true }).click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
  }
  await page.screenshot({ path: "test-results/users-wizard-roles-mobile.png" });
  expect(
    await dialog
      .locator(".table-scroll")
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(runtimeErrors).toEqual([]);
});

test("user wizard can assign an existing profile without creating another profile", async ({
  page,
}) => {
  const { requests, runtimeErrors } = await setup(page);
  const dialog = await fillNewUser(page);
  await dialog
    .getByRole("tab", { name: "Permission profiles", exact: true })
    .click();
  await dialog
    .getByLabel("Create individual permission profile", { exact: true })
    .uncheck();
  await dialog
    .getByRole("button", { name: "Add permission profile", exact: true })
    .click();
  await dialog
    .getByRole("checkbox", {
      name: "Tambahkan profile Shared Operations",
      exact: true,
    })
    .check();
  await dialog
    .getByRole("button", { name: "Selesai memilih", exact: true })
    .click();
  await dialog.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(
    requests.filter((request) =>
      request.path.endsWith("/create-permission-profile"),
    ),
  ).toHaveLength(0);
  const create = requests.find(
    (request) => request.path === "/api/v2/user" && request.method === "POST",
  );
  expect(create.body.permissionProfiles).toEqual([
    { identPermissionProfile: 62 },
  ]);
  expect(runtimeErrors).toEqual([]);
});

test("user editor changes profile roles and assignments, while details remain readable in view mode", async ({
  page,
}) => {
  const { requests, runtimeErrors, roles } = await setup(page);
  roles.push({
    identUserRole: 28,
    shortname: "Auditor",
    name: "Auditor",
    activationStatus: "Active",
  });
  await nav(page, "Manajemen User");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("tab", { name: "Permission profile", exact: true })
    .click();
  await dialog
    .getByLabel("Profile name", { exact: true })
    .fill("AKN/tester-updated");
  await dialog.getByRole("tab", { name: "Roles", exact: true }).click();
  await expect(
    dialog.getByRole("checkbox", { name: "Pilih role Operator", exact: true }),
  ).toBeChecked();
  await dialog
    .getByRole("checkbox", { name: "Pilih role Auditor", exact: true })
    .check();
  await page.screenshot({
    path: "test-results/users-editor-roles-desktop.png",
  });
  await dialog
    .getByRole("tab", { name: "Permission profiles", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Add permission profile", exact: true })
    .click();
  await dialog
    .getByRole("checkbox", {
      name: "Tambahkan profile Shared Operations",
      exact: true,
    })
    .check();
  await dialog
    .getByRole("button", { name: "Selesai memilih", exact: true })
    .click();
  await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
  await page.getByRole("button", { name: "Ya, simpan", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const profile = requests.find((request) =>
    request.path.endsWith("/update-permission-profile"),
  );
  expect(profile.method).toBe("PUT");
  const form = new URLSearchParams(profile.body);
  expect(form.get("identPermissionProfile")).toBe("60");
  expect(form.get("name")).toBe("AKN/tester-updated");
  expect(form.get("userRoles[1].identUserRole")).toBe("28");
  const update = requests.find(
    (request) => request.path === "/api/v2/user" && request.method === "PUT",
  );
  expect(update.body.permissionProfiles).toEqual([
    { identPermissionProfile: 60 },
    { identPermissionProfile: 62 },
  ]);
  expect(update.body.password).toBeUndefined();
  await page.getByRole("button", { name: "Detail", exact: true }).click();
  await dialog.getByRole("tab", { name: "Roles", exact: true }).click();
  await expect(
    dialog.getByRole("checkbox", { name: "Pilih role Auditor", exact: true }),
  ).toBeChecked();
  await expect(
    dialog.getByRole("checkbox", { name: "Pilih role Auditor", exact: true }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("button", { name: "Simpan", exact: true }),
  ).toHaveCount(0);
  expect(runtimeErrors).toEqual([]);
});

test("populated individual user form updates roles through Users and accepts the backend profile copy", async ({
  page,
}) => {
  const { requests, runtimeErrors, roles } = await setup(page);
  roles.push({
    identUserRole: 28,
    shortname: "Auditor",
    name: "Auditor",
    activationStatus: "Active",
  });
  const dialog = await fillNewUser(page);
  await dialog.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page
    .getByRole("row")
    .filter({
      has: page.getByRole("cell", {
        name: "new-user@example.test",
        exact: true,
      }),
    })
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  await expect(dialog.getByLabel("Nama", { exact: true })).toHaveValue(
    "User Baru",
  );
  await dialog.getByLabel("Nama", { exact: true }).fill("CUSTOMER UI Updated");
  await dialog.getByLabel("Email", { exact: true }).fill("CUSTOMER_UI");
  await dialog.getByRole("tab", { name: "Roles", exact: true }).click();
  await expect(
    dialog.getByRole("checkbox", { name: "Pilih role Operator", exact: true }),
  ).toBeChecked();
  await dialog
    .getByRole("checkbox", { name: "Pilih role Auditor", exact: true })
    .check();
  await dialog.getByRole("button", { name: "Simpan", exact: true }).click();
  await page.getByRole("button", { name: "Ya, simpan", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const update = requests.find(
    (request) => request.path === "/api/v2/user" && request.method === "PUT",
  );
  expect(update.body.lifecycleEntity.identRevision).toBe(32);
  expect(update.body.permissionProfiles[0].identPermissionProfile).toBe(61);
  expect(update.body.permissionProfiles[0].userAccount).toEqual({ ident: 8 });
  expect(
    update.body.permissionProfiles[0].userRoles.map(
      (role) => role.identUserRole,
    ),
  ).toEqual([17, 28]);
  expect(update.body.password).toBeUndefined();
  expect(
    requests.some((request) =>
      request.path.endsWith("/update-permission-profile"),
    ),
  ).toBe(false);
  await page
    .getByRole("row")
    .filter({
      has: page.getByRole("cell", { name: "CUSTOMER_UI", exact: true }),
    })
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  await expect(dialog.getByLabel("Nama", { exact: true })).toHaveValue(
    "CUSTOMER UI Updated",
  );
  await dialog.getByRole("tab", { name: "Roles", exact: true }).click();
  await expect(
    dialog.getByRole("checkbox", { name: "Pilih role Auditor", exact: true }),
  ).toBeChecked();
  expect(runtimeErrors).toEqual([]);
});

test("missing Vito permissions are reported as unavailable until the backend provides them", async ({
  page,
}) => {
  const { requests, runtimeErrors } = await setup(page);
  let profilesAvailable = false;
  const user = () => ({
    id: 115,
    username: "vito",
    name: "Vito",
    email: "vito@example.test",
    identActivationType: 1,
    ...(profilesAvailable
      ? {
          permissionProfiles: [
            {
              identPermissionProfile: 60,
              name: "AKN/vito",
              userRoles: [
                {
                  identUserRole: 17,
                  shortname: "Operator",
                  name: "Operator",
                  activationStatus: "Active",
                },
              ],
            },
          ],
        }
      : {}),
  });
  await page.route("**/__akun/api/v2/user", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ data: [user()] }),
    }),
  );
  await page.route("**/__akun/api/v2/user/115", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(user()),
    }),
  );
  await nav(page, "Manajemen User");
  await expect(
    page.getByRole("cell", { name: "Belum diterima dari server", exact: true }),
  ).toHaveCount(2);
  await expect(
    page.getByRole("cell", { name: "Belum ada profile", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText("Permission profile user belum dikirim oleh server.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Simpan", exact: true }),
  ).toBeDisabled();
  await dialog
    .getByRole("tab", { name: "Permission profiles", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Add permission profile", exact: true }),
  ).toBeDisabled();
  await expect(
    dialog.getByText("Belum ada permission profile.", { exact: false }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  profilesAvailable = true;
  await page.getByRole("button", { name: "Muat ulang", exact: true }).click();
  await expect(
    page.getByRole("cell", { name: "AKN/vito", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "Operator", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Simpan", exact: true }),
  ).toBeEnabled();
  await dialog.getByRole("tab", { name: "Roles", exact: true }).click();
  await expect(
    dialog.getByRole("checkbox", { name: "Pilih role Operator", exact: true }),
  ).toBeChecked();
  expect(requests.some((request) => request.method === "PUT")).toBe(false);
  expect(runtimeErrors).toEqual([]);
});

test("management lists keep totals while filtering and render null values as empty cells", async ({
  page,
}) => {
  const { runtimeErrors } = await setup(page);
  await page.route("**/__akun/api/v2/user", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify([
        {
          id: 7,
          name: null,
          username: "tester",
          email: null,
          permissionProfiles: [],
        },
        {
          id: 8,
          name: "Second User",
          username: "second",
          email: "second@example.test",
          permissionProfiles: [],
        },
      ]),
    }),
  );
  await nav(page, "Manajemen User");
  await expect(page.locator(".management-count")).toHaveText("Total: 2 users");
  const first = page.locator(".users-list tbody tr").first();
  await expect(first.locator("td").nth(1)).toHaveText("");
  await expect(first.locator("td").nth(2)).toHaveText("");
  await page.getByLabel("Cari user", { exact: true }).fill("second");
  await expect(page.locator(".management-count")).toHaveText(
    "Total: 2 users · 1 ditampilkan",
  );
  await page
    .getByRole("button", { name: "Tampilkan semua", exact: true })
    .click();
  await expect(page.locator(".users-list tbody tr")).toHaveCount(2);
  await page.screenshot({ path: "test-results/users-list-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(
    page.getByRole("button", { name: "+ Tambah user", exact: true }),
  ).toBeInViewport();
  await page.screenshot({ path: "test-results/users-list-mobile.png" });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.route("**/__akun/api/v2/user/fetchUserRoles", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify([
        {
          identUserRole: 17,
          shortname: "Operator",
          name: "Operator",
          description: null,
          activationStatus: "Active",
        },
        {
          identUserRole: 18,
          shortname: "Auditor",
          name: null,
          description: null,
          activationStatus: "Active",
        },
      ]),
    }),
  );
  await nav(page, "User Roles");
  await expect(page.locator(".management-count")).toHaveText("Total: 2 roles");
  const descriptionColumn = await page
    .locator(".roles-list")
    .getByRole("columnheader", { name: "Description", exact: true })
    .evaluate((cell) => cell.cellIndex);
  await expect(
    page
      .locator(".roles-list tbody tr")
      .first()
      .locator("td")
      .nth(descriptionColumn),
  ).toHaveText("");
  await page.getByLabel("Cari role", { exact: true }).fill("Auditor");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.locator(".management-count")).toHaveText(
    "Total: 2 roles · 1 ditampilkan",
  );
  await page.screenshot({ path: "test-results/roles-list-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("button", { name: "Tampilkan semua", exact: true }),
  ).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "test-results/roles-list-mobile.png" });
  expect(runtimeErrors).toEqual([]);
});

test("User Roles follows details and permission matrix reference with keyboard and mobile support", async ({
  page,
}) => {
  const { requests, runtimeErrors } = await setup(page);
  await nav(page, "User Roles");
  await expect(
    page.getByRole("cell", { name: "Operator", exact: true }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "+ New user role" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Short name", { exact: true }).fill("New_Operator");
  await dialog.getByLabel("Nama role", { exact: true }).fill("New Operator");
  await dialog.getByLabel("Deskripsi", { exact: true }).fill("Role uji lokal");
  await dialog.getByRole("tab", { name: "Details", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    dialog.getByRole("tab", { name: "Role content", exact: true }),
  ).toBeFocused();
  await dialog
    .getByRole("checkbox", { name: "Include AccountGroup", exact: true })
    .check();
  await dialog
    .getByLabel("Level akses AccountGroup", { exact: true })
    .selectOption("4");
  await expect(dialog.getByText("Auth level", { exact: true })).toHaveCount(0);
  await expect(
    dialog.getByLabel("Level akses AuditTrail", { exact: true }),
  ).toBeDisabled();
  await expect(
    dialog.getByLabel("Level akses AuditTrail", { exact: true }),
  ).toHaveValue("2");
  await page.screenshot({ path: "test-results/user-role-matrix-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "test-results/user-role-matrix-mobile.png" });
  await dialog
    .getByRole("button", { name: "Simpan role", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("cell", { name: "New_Operator", exact: true }),
  ).toBeVisible();
  const request = requests.find((request) =>
    request.path.endsWith("/create-user-role"),
  );
  const form = new URLSearchParams(request.body);
  expect(form.get("userRoleFunctions[0].function.identFunction")).toBe("31");
  expect(form.get("userRoleFunctions[0].accessLevel.identAccessLevel")).toBe(
    "4",
  );
  expect(form.has("userRoleFunctions[1].function.identFunction")).toBe(false);
  expect(runtimeErrors).toEqual([]);
});

test("existing roles show the entire editable catalog with their own grants and default View", async ({
  page,
}) => {
  const { requests, runtimeErrors } = await setup(page);
  await page.route("**/__akun/api/v2/user/fetchUserRoles", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify([
        {
          identUserRole: 71,
          shortname: "Approver",
          name: "Approver",
          userRoleFunctions: [
            {
              function: { identFunction: "31" },
              accessLevel: { identAccessLevel: 4 },
            },
          ],
        },
        {
          identUserRole: 72,
          shortname: "Auditor",
          name: "Auditor",
          userRoleFunctions: [
            { function: { ident: 32 }, accessLevel: { identAccessLevel: 3 } },
          ],
        },
        {
          identUserRole: 73,
          shortname: "Empty",
          name: "Empty",
          userRoleFunctions: [],
        },
      ]),
    }),
  );
  await nav(page, "User Roles");
  for (const [role, assigned, unassigned, level] of [
    ["Approver", "AccountGroup", "AuditTrail", "4"],
    ["Auditor", "AuditTrail", "AccountGroup", "3"],
    ["Empty", null, "AccountGroup", null],
  ]) {
    await page
      .getByRole("row")
      .filter({
        has: page.getByRole("cell", { name: role, exact: true }).first(),
      })
      .getByRole("button", { name: "Detail", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("tab", { name: "Role content", exact: true })
      .click();
    await expect(
      dialog.getByRole("checkbox", {
        name: "Include AccountGroup",
        exact: true,
      }),
    ).toBeEnabled();
    await expect(
      dialog.getByRole("checkbox", {
        name: `Include ${unassigned}`,
        exact: true,
      }),
    ).not.toBeChecked();
    await expect(
      dialog.getByLabel(`Level akses ${unassigned}`, { exact: true }),
    ).toHaveValue("2");
    if (assigned) {
      await expect(
        dialog.getByRole("checkbox", {
          name: `Include ${assigned}`,
          exact: true,
        }),
      ).toBeChecked();
      await expect(
        dialog.getByLabel(`Level akses ${assigned}`, { exact: true }),
      ).toHaveValue(level);
    }
    await dialog.getByRole("button", { name: "Tutup", exact: true }).click();
  }
  await page.getByLabel("Cari role", { exact: true }).fill("Auditor");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    page.getByRole("cell", { name: "Approver", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Tampilkan semua", exact: true })
    .click();
  await expect(
    page.getByRole("cell", { name: "Approver", exact: true }).first(),
  ).toBeVisible();
  expect(
    requests.some((request) => request.path === "/api/v2/user/getAccessLevels"),
  ).toBe(true);
  expect(
    requests.some((request) => request.path === "/api/v2/user/getAuthLevels"),
  ).toBe(false);
  expect(requests.some((request) => request.method !== "GET")).toBe(false);
  expect(runtimeErrors).toEqual([]);
});

test("role edits use API access IDs, reset unchecked functions to View, and persist all editable details", async ({
  page,
}) => {
  const { requests, runtimeErrors } = await setup(page);
  await page.route("**/__akun/api/v2/user/getAccessLevels", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify([
        { ident: 22, accessLevelName: "View" },
        { identAccessLevel: 44, accessLevelName: "Approve custom" },
      ]),
    }),
  );
  await nav(page, "User Roles");
  await page.getByRole("button", { name: "Detail", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Short name", { exact: true })
    .fill("Operator_Updated");
  await dialog
    .getByLabel("Nama role", { exact: true })
    .fill("Updated Operator");
  await dialog
    .getByLabel("Deskripsi", { exact: true })
    .fill("Deskripsi yang diperbarui");
  await dialog
    .getByLabel("Status role", { exact: true })
    .selectOption("Suspended");
  await dialog.getByLabel("Applicable for PoA", { exact: true }).check();
  await dialog.getByRole("tab", { name: "Role content", exact: true }).click();
  const include = dialog.getByRole("checkbox", {
    name: "Include AccountGroup",
    exact: true,
  });
  const access = dialog.getByLabel("Level akses AccountGroup", { exact: true });
  await expect(access).toHaveValue("22");
  await include.check();
  await access.selectOption("44");
  await include.uncheck();
  await expect(access).toHaveValue("22");
  await expect(access).toBeDisabled();
  await include.check();
  await expect(access).toHaveValue("22");
  await access.selectOption("44");
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    await expect(access).toBeInViewport();
    expect(
      await dialog
        .locator(".role-permissions")
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await dialog
    .getByRole("button", { name: "Simpan role", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const update = requests.find((request) =>
    request.path.endsWith("/update-user-role"),
  );
  expect(update.method).toBe("PUT");
  const form = new URLSearchParams(update.body);
  expect(form.get("identUserRole")).toBe("17");
  expect(form.get("activationStatus")).toBe("Suspended");
  expect(form.get("applicableForPOA")).toBe("true");
  expect(form.get("userRoleFunctions[0].accessLevel.identAccessLevel")).toBe(
    "44",
  );
  expect(form.has("userRoleFunctions[1].function.identFunction")).toBe(false);
  await page.getByRole("button", { name: "Detail", exact: true }).click();
  await expect(dialog.getByLabel("Nama role", { exact: true })).toHaveValue(
    "Updated Operator",
  );
  await expect(dialog.getByLabel("Deskripsi", { exact: true })).toHaveValue(
    "Deskripsi yang diperbarui",
  );
  await dialog.getByRole("tab", { name: "Role content", exact: true }).click();
  await expect(access).toHaveValue("44");
  await include.uncheck();
  await dialog
    .getByRole("button", { name: "Simpan role", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const updates = requests.filter((request) =>
    request.path.endsWith("/update-user-role"),
  );
  expect(
    new URLSearchParams(updates[1].body).has(
      "userRoleFunctions[0].function.identFunction",
    ),
  ).toBe(false);
  expect(runtimeErrors).toEqual([]);
});

test("an unconfirmed role edit verifies fields and permissions without repeating the write", async ({
  page,
}) => {
  const { runtimeErrors } = await setup(page);
  let writes = 0;
  let confirmed = false;
  await page.route("**/__akun/api/v2/user/update-user-role", (route) => {
    writes++;
    return route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ message: "Response lost" }),
    });
  });
  await nav(page, "User Roles");
  await page.getByRole("button", { name: "Detail", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Nama role", { exact: true })
    .fill("Operator Updated");
  await dialog.getByRole("tab", { name: "Role content", exact: true }).click();
  await dialog
    .getByRole("checkbox", { name: "Include AccountGroup", exact: true })
    .check();
  await dialog
    .getByLabel("Level akses AccountGroup", { exact: true })
    .selectOption("4");
  await dialog
    .getByRole("button", { name: "Simpan role", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Verifikasi role", exact: true }),
  ).toBeEnabled();
  await page.route("**/__akun/api/v2/user/fetchUserRoles", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify([
        {
          identUserRole: 17,
          shortname: "Operator",
          name: "Operator Updated",
          description: "Operasional",
          activationStatus: "Active",
          userRoleFunctions: confirmed
            ? [
                {
                  function: { identFunction: 31 },
                  accessLevel: { identAccessLevel: 4 },
                },
              ]
            : [],
        },
      ]),
    }),
  );
  await dialog
    .getByRole("button", { name: "Verifikasi role", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText("belum sesuai");
  expect(writes).toBe(1);
  confirmed = true;
  await dialog
    .getByRole("button", { name: "Verifikasi role", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toBe(1);
  expect(runtimeErrors).toEqual([]);
});
