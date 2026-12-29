const { test, expect } = require("@playwright/test");
const fs = require("node:fs");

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
    grants = null,
    permissionsFail = false,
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
    if (path === "/api/v2/user/fetchAuthorizedPermissionProfiles") {
      if (permissionsFail)
        return json({ message: "Permission unavailable" }, 503);
      const functions =
        grants ||
        Object.fromEntries(
          [
            "AkunKeuangan",
            "Category",
            "Transaction",
            "Integration",
            "API Documentation",
            "AI Chatbot",
            "API Logging",
            "AuditTrail",
            "DailySchedule",
            "FileUpload",
            "SettlementInstruction",
            "SystemProperties",
            "UserAccount",
            "UserRoleManagement",
          ].map((name) => [name, "Approve"]),
        );
      return json([
        ...permissionProfiles,
        {
          identPermissionProfile: 900,
          name: "Fixture Authorization",
          userRoles: [
            {
              activationStatus: "Active",
              userRoleFunctions: Object.entries(functions).map(
                ([name, level]) => ({
                  function: { functionName: name },
                  accessLevel: { accessLevelName: level },
                }),
              ),
            },
          ],
        },
      ]);
    }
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
    if (path === "/event/eventtypes")
      return json([
        "WEB_REQUEST",
        "INCOMING_MESSAGE",
        "SCHEDULED_EVENT",
        "SYSTEM_EVENT",
        "DATA_MIGRATION",
      ]);
    if (path === "/event/evententrynames")
      return json([
        "START",
        "ERROR",
        "STOP",
        "WARN",
        "CREATED",
        "UPDATED",
        "DELETED",
        "RESULT",
        "SENDING",
      ]);
    if (path === "/event/events")
      return json(
        url.searchParams.get("eventId") === "empty"
          ? []
          : [
              {
                id: url.searchParams.get("eventId") || "fixture-audit-event",
                name: "/api/v2/user",
                type: "WEB_REQUEST",
                userName: "AKN/VITO",
                participantMainId: "AKN/VITO",
                timeStamp: "2026-04-21T23:23:46+07:00",
              },
            ],
      );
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
    .locator(".fin-shell > .sidebar")
    .getByRole("navigation", { name: "Navigasi utama" })
    .getByRole("button", { name, exact: true })
    .click();

test("login preserves its chosen mode and reads session grants before protected data", async ({
  page,
}) => {
  const { requests, runtimeErrors } = await setup(page, { login: false });
  await expect(page.getByLabel("Versi API", { exact: true })).toHaveCount(0);
  await page.getByLabel("Email / Username").fill("test@example.com");
  await page.getByLabel("Password", { exact: true }).fill("fixture-secret");
  await page
    .getByRole("button", { name: "Masuk ke IFINTRACK", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: /^Halo,/ })).toBeVisible();
  const login = requests.findIndex((r) => r.path === "/api/v1/user/loginv2");
  const permissions = requests.findIndex((r) =>
    r.path.endsWith("/fetchAuthorizedPermissionProfiles"),
  );
  const accounts = requests.findIndex((r) => r.path === "/api/v1/akunkeuangan");
  expect(login).toBeGreaterThanOrEqual(0);
  expect(permissions).toBeGreaterThan(login);
  expect(accounts).toBeGreaterThan(permissions);
  expect(runtimeErrors).toEqual([]);
});

for (const level of ["View", "Initiate", "Approve"]) {
  test(`account menu honors ${level} and blocks unauthorized saved tabs and search results`, async ({
    page,
  }) => {
    const { requests, runtimeErrors } = await setup(page, {
      grants: { AkunKeuangan: level },
      production: true,
    });
    await expect(page.locator("#workspace h1")).toHaveText("Akun Keuangan");
    await expect(
      page.getByRole("button", { name: "+ Buat akun", exact: true }),
    ).toHaveCount(level === "View" ? 0 : 1);
    await expect(
      page.getByRole("button", { name: "Edit", exact: true }),
    ).toHaveCount(level === "View" ? 0 : 2);
    await expect(
      page.getByRole("button", { name: "Buka asisten AI", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Log / })).toHaveCount(0);
    await page.getByLabel("Pencarian cepat").fill("Manajemen");
    await expect(
      page.locator(".search-results").getByRole("button"),
    ).toHaveCount(0);
    await page.getByLabel("Pencarian cepat").fill("");
    await page.evaluate(() =>
      sessionStorage.setItem(
        "fintrack.tabs",
        JSON.stringify({
          seq: 3,
          activeId: 2,
          tabs: [{ id: 2, route: "users", params: {}, akunId: null }],
        }),
      ),
    );
    await page.reload();
    await expect(page.locator("#workspace h1")).toHaveText("Akun Keuangan");
    expect(
      requests.some((r) => r.path === "/api/v2/user" && r.method === "GET"),
    ).toBe(false);
    expect(runtimeErrors).toEqual([]);
  });
}

test("View-only user and role administration keeps details readable and disables writes", async ({
  page,
}) => {
  const { requests, runtimeErrors } = await setup(page, {
    grants: { UserAccount: "View", UserRoleManagement: "View" },
  });
  await expect(page.locator("#workspace h1")).toHaveText("Manajemen User");
  await expect(
    page.getByRole("button", { name: "+ Tambah user", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Hapus", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Detail", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByLabel("Nama", { exact: true }),
  ).toHaveValue("Test User");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Tutup", exact: true })
    .click();
  await nav(page, "User Roles");
  await expect(
    page.getByRole("button", { name: "+ New user role", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Detail", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Nama role", { exact: true })).toBeDisabled();
  await dialog.getByRole("tab", { name: "Role content", exact: true }).click();
  await expect(
    dialog.getByRole("checkbox", { name: "Include AccountGroup", exact: true }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("button", { name: "Simpan role", exact: true }),
  ).toHaveCount(0);
  expect(requests.some((r) => r.path === "/api/v1/akunkeuangan")).toBe(false);
  expect(requests.some((r) => ["PUT", "DELETE"].includes(r.method))).toBe(
    false,
  );
  expect(runtimeErrors).toEqual([]);
});

test("direct calls through the frontend client cannot bypass View permissions or auth flags", async ({
  page,
}) => {
  const { requests, runtimeErrors } = await setup(page, {
    grants: { AkunKeuangan: "View", "AI Chatbot": "View" },
  });
  await expect(page.locator("#workspace h1")).toHaveText("Akun Keuangan");
  const denied = await page.evaluate(async () => {
    const { API } = await import("/src/services/api.js");
    const { executeToolAction } = await import("/src/services/mcp.js");
    const { getSnapshot } = await import("/src/store/session.js");
    const session = getSnapshot();
    const actions = [
      () => API.createAkun({ name: "Blocked", accountType: 1 }),
      () => API.request("PUT", "/api/v2/user", { json: {}, auth: false }),
      () => API.replaySettlement(),
      () =>
        API.request(
          "POST",
          "/dailyschedule/scheduledEvent/triggerEvent/forcedRun",
        ),
      () =>
        executeToolAction(
          {
            tool: "create_account",
            session: { host: session.host, token: session.token },
          },
          "blocked",
        ),
    ];
    const results = [];
    for (const action of actions) {
      try {
        await action();
        results.push("sent");
      } catch (e) {
        results.push(e.code);
      }
    }
    return results;
  });
  expect(denied).toEqual(Array(5).fill("FRONTEND_PERMISSION_DENIED"));
  expect(
    requests.some((r) => ["POST", "PUT", "DELETE"].includes(r.method)),
  ).toBe(false);
  expect(
    requests.some(
      (r) => r.path === "/api/v1/integration" || r.path.endsWith("/mcp"),
    ),
  ).toBe(false);
  expect(runtimeErrors).toEqual([]);
});

test("a full-access UI session cannot reuse grants for another host or a replaced token", async ({
  page,
}) => {
  const { requests } = await setup(page);
  await expect(page.getByRole("heading", { name: /^Halo,/ })).toBeVisible();
  const result = await page.evaluate(async () => {
    const { API } = await import("/src/services/api.js");
    const { updateSession } = await import("/src/store/session.js");
    const codes = [];
    try {
      await API.createAkun(
        { name: "Blocked", accountType: 1 },
        { host: "http://other.invalid" },
      );
    } catch (e) {
      codes.push(e.code);
    }
    updateSession({ token: "replaced-token" });
    try {
      await API.createAkun({ name: "Blocked", accountType: 1 });
    } catch (e) {
      codes.push(e.code);
    }
    return codes;
  });
  expect(result).toEqual([
    "FRONTEND_PERMISSION_DENIED",
    "FRONTEND_PERMISSION_DENIED",
  ]);
  expect(
    requests.some(
      (r) => r.method === "POST" && r.path === "/api/v1/akunkeuangan",
    ),
  ).toBe(false);
});

test("financial View keeps dashboard and transaction details without create or edit controls", async ({
  page,
}) => {
  await setup(page, {
    grants: { AkunKeuangan: "View", Category: "View", Transaction: "View" },
  });
  await expect(page.getByRole("heading", { name: /^Halo,/ })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Catat transaksi/i }),
  ).toHaveCount(0);
  await nav(page, "Transaksi");
  await expect(
    page.getByRole("button", { name: /Catat transaksi/i }),
  ).toHaveCount(0);
  await page
    .getByRole("row")
    .filter({ hasText: "Gaji Oktober" })
    .getByRole("button", { name: "Detail", exact: true })
    .click();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
});

test("View-only upload and integration hide mutation controls", async ({
  page,
}) => {
  const { requests } = await setup(page, {
    grants: { FileUpload: "View", Integration: "View" },
  });
  await nav(page, "Upload File");
  await expect(
    page.getByRole("button", { name: "Upload", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel("File", { exact: true })).toBeDisabled();
  await nav(page, "Integrasi");
  await expect(
    page.getByRole("button", { name: "Jalankan replay", exact: true }),
  ).toHaveCount(0);
  expect(requests.some((r) => r.path === "/api/v1/integration")).toBe(false);
});

test("AI View cannot approve a proposed mutation even when its menu is visible", async ({
  page,
}) => {
  const { requests, runtimeErrors } = await setup(page, {
    grants: { "AI Chatbot": "View", Category: "View" },
    toolChat: true,
  });
  await page
    .getByRole("button", { name: "Buka asisten AI", exact: true })
    .click();
  await page
    .getByLabel("Pertanyaan", { exact: true })
    .fill("Buat kategori baca saja");
  await page.getByRole("button", { name: "Tanya ↵", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Tolak", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Izinkan sekali", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Selalu izinkan", exact: true }),
  ).toHaveCount(0);
  expect(
    requests.some((r) => r.path === "/api/v1/category" && r.method === "POST"),
  ).toBe(false);
  expect(runtimeErrors).toEqual([]);
});

test("a changed login token drops old grants while the new authorization request is pending", async ({
  page,
}) => {
  const { runtimeErrors } = await setup(page);
  await nav(page, "Manajemen User");
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(
    "**/__akun/api/v2/user/fetchAuthorizedPermissionProfiles",
    async (route) => {
      await held;
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify([
          {
            userRoles: [
              {
                userRoleFunctions: [
                  {
                    function: { functionName: "AkunKeuangan" },
                    accessLevel: { accessLevelName: "View" },
                  },
                ],
              },
            ],
          },
        ]),
      });
    },
  );
  await page.evaluate(() => {
    localStorage.setItem("fintrack.token", "new-low-privilege-token");
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "fintrack.token",
        newValue: "new-low-privilege-token",
      }),
    );
  });
  await expect(
    page
      .getByRole("navigation")
      .getByRole("button", { name: "Manajemen User", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "+ Tambah user", exact: true }),
  ).toHaveCount(0);
  release();
  await expect(page.locator("#workspace h1")).toHaveText("Akun Keuangan");
  await expect(
    page.getByRole("button", { name: "+ Buat akun", exact: true }),
  ).toHaveCount(0);
  expect(runtimeErrors).toEqual([]);
});

for (const level of ["View", "Initiate", "Approve"]) {
  test(`Daily Schedule ${level} separates read, initiate and force approval actions`, async ({
    page,
  }) => {
    const { requests } = await setup(page, {
      grants: { DailySchedule: level },
    });
    await expect(
      page.getByRole("heading", { name: "2 event", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Aksi event Settlement", exact: true })
      .click();
    await expect(
      page.getByRole("menuitem", { name: "Details…", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "Trigger", exact: true }),
    ).toHaveCount(level === "View" ? 0 : 1);
    await expect(
      page.getByRole("menuitem", { name: "Force run", exact: true }),
    ).toHaveCount(level === "Approve" ? 1 : 0);
    expect(
      requests.some(
        (r) => r.method === "POST" && r.path.includes("scheduledEvent"),
      ),
    ).toBe(false);
  });
}

test("permission failures and empty grants keep protected menus and requests closed", async ({
  page,
}) => {
  const { requests, runtimeErrors } = await setup(page, {
    permissionsFail: true,
  });
  await expect(page.getByRole("alert")).toContainText("Permission unavailable");
  await expect(
    page.locator(".fin-shell > .sidebar nav").getByRole("button"),
  ).toHaveCount(0);
  expect(requests.some((r) => r.path === "/api/v1/akunkeuangan")).toBe(false);
  await page.route(
    "**/__akun/api/v2/user/fetchAuthorizedPermissionProfiles",
    (route) => route.fulfill({ contentType: "application/json", body: "[]" }),
  );
  await page.getByRole("button", { name: "Coba lagi", exact: true }).click();
  await expect(
    page.getByText("Belum ada menu yang dapat diakses", { exact: false }),
  ).toBeVisible();
  expect(requests.some((r) => r.path === "/api/v1/akunkeuangan")).toBe(false);
  expect(runtimeErrors).toEqual([]);
});

test("permission failure remains fail-closed without offering a legacy login",async({page})=>{
 const {requests,runtimeErrors}=await setup(page,{permissionsFail:true});
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.getByRole('button',{name:'Masuk ulang menggunakan v2',exact:true})).toHaveCount(0);
 await expect(page.locator('#workspace')).toContainText('Hak akses belum dapat diverifikasi');
 expect(requests.some(r=>r.path==='/api/v1/akunkeuangan')).toBe(false);expect(runtimeErrors).toEqual([]);
});

test("Users search distinguishes role, name, username and email and aligns identifier columns", async ({
  page,
}) => {
  const { runtimeErrors } = await setup(page);
  await page.route("**/__akun/api/v2/user", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify([
        {
          id: 7,
          name: "Rani",
          username: "operator.rani",
          email: "rani@example.test",
          permissionProfiles: [
            {
              userRoles: [
                {
                  identUserRole: 17,
                  shortname: "Operator",
                  name: "Account Operations",
                },
              ],
            },
          ],
        },
        {
          id: 18,
          name: "Budi",
          username: "budi",
          email: "audit@example.test",
          permissionProfiles: [
            {
              userRoles: [
                {
                  identUserRole: 28,
                  shortname: "Audit",
                  name: "Audit Readers",
                },
              ],
            },
          ],
        },
        {
          id: 153,
          name: null,
          username: "plain",
          email: null,
          permissionProfiles: [],
        },
      ]),
    }),
  );
  await nav(page, "Manajemen User");
  const by = page.getByLabel("Cari berdasarkan", { exact: true });
  const search = page.getByLabel("Cari user", { exact: true });
  for (const [field, value, username] of [
    ["role", "account operations", "operator.rani"],
    ["name", "budi", "budi"],
    ["username", "operator.rani", "operator.rani"],
    ["email", "audit@", "budi"],
  ]) {
    await by.selectOption(field);
    await search.fill(value);
    await expect(page.locator(".users-list tbody tr")).toHaveCount(1);
    await expect(
      page.getByRole("cell", { name: username, exact: true }),
    ).toBeVisible();
  }
  await by.selectOption("username");
  await search.fill("audit@");
  await expect(page.locator(".users-list tbody tr")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Tampilkan semua", exact: true })
    .click();
  await expect(page.locator(".users-list tbody tr")).toHaveCount(3);
  expect(
    await page
      .locator("th.identifier")
      .evaluate((e) => getComputedStyle(e).textAlign),
  ).toBe("center");
  expect(
    await page
      .locator("td.identifier")
      .first()
      .evaluate((e) => getComputedStyle(e).textAlign),
  ).toBe("center");
  await page.screenshot({ path: "test-results/users-search-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(by).toBeInViewport();
  const selectBox = await by.boundingBox(),
    inputBox = await search.boundingBox();
  expect(inputBox.y).toBeGreaterThan(selectBox.y + selectBox.height);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "test-results/users-search-mobile.png" });
  expect(runtimeErrors).toEqual([]);
});

test("User Roles can search role names and assigned users without fetching users for role-only search", async ({
  page,
}) => {
  const { requests, runtimeErrors, roles } = await setup(page);
  roles.push({
    identUserRole: 28,
    shortname: "Audit",
    name: "Audit Readers",
    activationStatus: "Active",
    userRoleFunctions: [],
  });
  await page.route("**/__akun/api/v2/user", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify([
        {
          id: 7,
          username: "rani",
          email: "rani@example.test",
          permissionProfiles: [{ userRoles: [roles[0]] }],
        },
        {
          id: 8,
          username: "budi",
          email: "audit@example.test",
          permissionProfiles: [{ userRoles: [roles[1]] }],
        },
      ]),
    }),
  );
  await nav(page, "User Roles");
  const by = page.getByLabel("Cari berdasarkan", { exact: true });
  const search = page.getByLabel("Cari role", { exact: true });
  await by.selectOption("name");
  await search.fill("Audit Readers");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.locator(".roles-list tbody tr")).toHaveCount(1);
  expect(requests.some((r) => r.path === "/api/v2/user")).toBe(false);
  for (const [field, query, role] of [
    ["username", "rani", "Operator"],
    ["email", "audit@", "Audit"],
  ]) {
    await by.selectOption(field);
    await search.fill(query);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.locator(".roles-list tbody tr")).toHaveCount(1);
    await expect(
      page.getByRole("cell", { name: role, exact: true }).first(),
    ).toBeVisible();
  }
  await page.screenshot({ path: "test-results/roles-search-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "test-results/roles-search-mobile.png" });
  expect(runtimeErrors).toEqual([]);
});

test("role membership and role data remain unavailable without UserAccount View", async ({
  page,
}) => {
  const { requests } = await setup(page, {
    grants: { UserRoleManagement: "View" },
  });
  // The Rust security read routes require UserAccount View for role lists too.
  await expect(page.getByText(/Belum ada menu yang dapat diakses/)).toBeVisible();
  await expect(page.getByRole("button", { name: "User Roles" })).toHaveCount(0);
  await expect(page.getByRole("option", { name: "Username" })).toHaveCount(0);
  await expect(page.getByRole("option", { name: "Email" })).toHaveCount(0);
  expect(requests.some(({ path }) =>
    path === "/api/v2/user" ||
    path === "/api/v2/user/fetchUserRoles" ||
    path.startsWith("/api/v2/user/getUserRoles/")
  )).toBe(false);
});

test("Audit Event ID and Limit keep a visible gap on desktop, tablet and mobile", async ({
  page,
}) => {
  await setup(page);
  await nav(page, "Audit Trail");
  for (const width of [1440, 700, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const event = await page
      .getByLabel("Event ID", { exact: true })
      .boundingBox();
    const limit = await page.getByLabel("Limit", { exact: true }).boundingBox();
    if (width > 520) {
      expect(limit.x - event.x - event.width).toBeGreaterThanOrEqual(12);
      expect(Math.abs(limit.y - event.y)).toBeLessThan(2);
    } else expect(limit.y - event.y - event.height).toBeGreaterThanOrEqual(12);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: `test-results/audit-form-${width}.png` });
  }
});
