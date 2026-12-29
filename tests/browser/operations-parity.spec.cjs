const { test, expect } = require("@playwright/test");
const { permissionProfiles } = require("./permission-fixture.cjs");

const eventTypes = [
  "WEB_REQUEST",
  "INCOMING_MESSAGE",
  "SCHEDULED_EVENT",
  "SYSTEM_EVENT",
  "DATA_MIGRATION",
];
const entryNames = [
  "START",
  "ERROR",
  "STOP",
  "WARN",
  "CREATED",
  "UPDATED",
  "DELETED",
  "RESULT",
  "SENDING",
];
const auditEvents = [
  {
    id: "audit-a",
    name: "Create customer",
    type: "WEB_REQUEST",
    userName: "AKN/OPS",
    participantMainId: "AKN/OPS",
    timeStamp: "2026-10-21T11:00:00+07:00",
  },
  {
    id: "audit-b",
    name: "Import portfolio",
    type: "DATA_MIGRATION",
    userName: "SYSTEM",
    participantMainId: "AKN",
    timeStamp: "2026-10-21T11:01:00+07:00",
  },
];

async function fixture(
  page,
  {
    rust = false,
    route = "audit",
    metadataFail = 0,
    searchFail = 0,
    entryFail = 0,
  } = {},
) {
  const errors = [],
    requests = [];
  const counts = { metadata: 0, search: 0, entries: 0 };
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-10-21T04:00:00Z"));
  await page.addInitScript(
    ({ route, rust }) => {
      localStorage.setItem("fintrack.token", "operations-fixture-token");
      localStorage.setItem("fintrack.identity", "ops@example.test");
      localStorage.setItem(
        "fintrack.host",
        rust
          ? "https://api-ifintrack.rafaelvito.online"
          : "http://fixture.invalid:9090",
      );
      localStorage.setItem(
        "fintrack.dailyScheduleHost",
        "http://fixture.invalid:9091",
      );
      localStorage.setItem("fintrack.loginAt", String(Date.now()));
      localStorage.setItem("fintrack.theme", "light");
      sessionStorage.setItem(
        "fintrack.tabs",
        JSON.stringify({
          seq: 2,
          activeId: 1,
          tabs: [{ id: 1, route, params: {}, akunId: 1 }],
        }),
      );
    },
    { route, rust },
  );
  await page.route("**/__akun/**", async (intercepted) => {
    const request = intercepted.request();
    const url = new URL(request.url());
    const endpoint = url.pathname.replace(/^\/__akun/, "");
    requests.push({
      path: endpoint,
      method: request.method(),
      query: url.searchParams.toString(),
    });
    const json = (data, status = 200) =>
      intercepted.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    if (request.method() !== "GET")
      return json(
        { error: "Unexpected mutation in read-only operations fixture" },
        405,
      );
    if (endpoint === "/api/v1/akunkeuangan")
      return json({
        data: [
          {
            id: 1,
            name: "Operations wallet",
            accountNumber: "OPS001",
            saldo: 5000000,
          },
        ],
      });
    if (endpoint === "/api/v2/user")
      return json([
        {
          id: 7,
          username: "ops",
          email: "ops@example.test",
          name: "Operations test",
        },
      ]);
    if (
      endpoint === "/api/v1/category/lists" ||
      endpoint === "/api/v1/transaksikeuangan/lists"
    )
      return json({ data: [] });
    if (endpoint === "/event/eventtypes")
      return ++counts.metadata <= metadataFail
        ? json({ error: "Metadata fixture unavailable" }, 503)
        : json(eventTypes);
    if (endpoint === "/event/evententrynames") return json(entryNames);
    if (endpoint === "/event/events") {
      if (++counts.search <= searchFail)
        return json({ error: "Audit search fixture unavailable" }, 503);
      // Like the Rust service: the last value wins and is split on commas.
      const types = (url.searchParams.getAll("eventType").at(-1) || "")
        .split(",")
        .filter(Boolean);
      return json(
        auditEvents.filter(
          (row) =>
            (!types.length || types.includes(row.type)) &&
            (!url.searchParams.get("eventId") ||
              row.id === url.searchParams.get("eventId")),
        ),
      );
    }
    if (endpoint === "/event/evententries") {
      if (++counts.entries <= entryFail)
        return json({ error: "Audit entries fixture unavailable" }, 503);
      const id = url.searchParams.get("eventId");
      return json(
        id === "audit-b"
          ? [
              {
                entryId: 20,
                name: "CREATED",
                eventId: id,
                businessIdentifier: "Portfolio Import",
                entityName: "Portfolio",
                timeStamp: "2026-10-21T11:01:00+07:00",
              },
            ]
          : [
              {
                entryId: 1,
                name: "START",
                eventId: id,
                timeStamp: "2026-10-21T11:00:00+07:00",
              },
              {
                entryId: 2,
                name: "CREATED",
                eventId: id,
                timeStamp: "2026-10-21T11:00:00+07:00",
                nanoSecondsOnTimestamp: 73302600,
                masterId: 35,
                revisionId: 36,
                businessIdentifier: "Customer",
                entityName: "CustomerPO",
                data: "UserPO[password=audit-private-fixture,salt=audit-salt-fixture] <script>window.operationsInjected = true</script>",
              },
              {
                entryId: 3,
                name: "STOP",
                eventId: id,
                timeStamp: "2026-10-21T11:00:01+07:00",
              },
            ],
      );
    }
    if (endpoint === "/api/v2/user/fetchAuthorizedPermissionProfiles")
      return json(permissionProfiles());
    if (endpoint === "/dailyschedule/ping") return json({ ready: true });
    if (endpoint === "/dailyschedule/business-services")
      return json([
        { id: 1, displayName: "Core CSD service" },
        { id: 2, displayName: "Other service" },
      ]);
    if (endpoint === "/dailyschedule/daily-schedule-event-actions")
      return json([
        {
          id: 7,
          beanName: "settle",
          name: "Settle instructions",
          needsConfirmation: true,
        },
      ]);
    if (endpoint === "/dailyschedule/event/scheduled")
      return intercepted.fulfill({
        contentType: "text/plain",
        body: "Name=id;Type=4\tName=name;Type=1\tName=status;Type=1\tName=business_service;Type=4\tName=scheduled_time;Type=2\tName=scheduleddatetime;Type=2\tName=hasdependencies;Type=4\tName=eventaction;Type=1\n1\tSettlement\tAWAITING_TRIGGER\t1\t2026-10-21T02:00Z\t2026-10-21 09:00\t1\tSettle instructions\n2\tEnd of day\tDONE\t1\t2026-10-21T03:00Z\t2026-10-21 10:00\t0\tClose day\n3\tOther service job\tDONE\t2\t2026-10-21T04:00Z\t2026-10-21 11:00\t0\tOther action",
      });
    if (/\/dailyschedule\/scheduledEvent\/\d+$/.test(endpoint))
      return json({
        id: Number(endpoint.split("/").at(-1)),
        name: "Settlement",
        status: "AWAITING_TRIGGER",
        scheduledTime: "2026-10-21T02:00Z",
        hidden: true,
        timeout: 11700,
        eventAction: { name: "Settle instructions", nonTransactional: false },
        dependencies: [{ id: 9, name: "Start of day" }],
      });
    if (endpoint === "/ai/config") return json({ enabled: false });
    return json({ data: [] });
  });
  await page.goto("/");
  return { errors, requests, counts };
}

const auditTable = (page) =>
  page.getByRole("table", { name: "Audit events", exact: true });
const entryTable = (page) =>
  page.getByRole("table", { name: "Audit event entries", exact: true });
async function noOverflow(page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test("audit parity loads backend metadata, selects actual events and redacts entry details", async ({
  page,
}) => {
  const state = await fixture(page);
  await expect(
    page.getByRole("button", { name: "Search", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Limit", { exact: true }).fill("10");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(auditTable(page).locator("tbody tr")).toHaveCount(2);
  await expect(entryTable(page).locator("tbody tr")).toHaveCount(3);
  const query = new URLSearchParams(
    state.requests.find((row) => row.path === "/event/events").query,
  );
  for (const key of [
    "eventId",
    "userId",
    "from",
    "to",
    "participantMainId",
    "eventType",
    "eventName",
    "limit",
    "entryData",
    "entryName",
    "entityType",
    "entryBusinessId",
  ])
    expect(query.has(key), key).toBe(true);
  expect(query.get("eventId")).toBe("");
  expect(query.get("entryName").split(",")).toHaveLength(9);
  expect(query.get("limit")).toBe("10");
  await expect(
    entryTable(page).getByRole("cell", { name: /\.0733026$/ }),
  ).toBeVisible();
  await entryTable(page)
    .getByRole("button", { name: "Lihat data", exact: true })
    .click();
  const detail = page.getByRole("dialog");
  await expect(detail.locator(".ops-data")).toContainText("[disamarkan]");
  await expect(detail.locator(".ops-data")).toContainText("<script>");
  expect(await page.evaluate(() => window.operationsInjected)).toBeUndefined();
  expect(await page.locator("body").innerText()).not.toContain(
    "audit-private-fixture",
  );
  await detail
    .getByRole("button", { name: "Tutup dialog", exact: true })
    .click();
  await auditTable(page)
    .getByRole("button", { name: "Import portfolio", exact: true })
    .click();
  await expect(entryTable(page).locator("tbody tr")).toHaveCount(1);
  await expect(entryTable(page)).toContainText("Portfolio Import");
  expect(state.counts.entries).toBe(2);
  await auditTable(page)
    .getByRole("button", { name: "Create customer", exact: true })
    .click();
  await expect(entryTable(page).locator("tbody tr")).toHaveCount(3);
  expect(state.counts.entries).toBe(2);
  await page.getByRole("button", { name: "Entry name", exact: true }).click();
  await page.getByRole("checkbox", { name: "CREATED", exact: true }).check();
  await page.getByRole("button", { name: "OK", exact: true }).click();
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(entryTable(page).locator("tbody tr")).toHaveCount(1);
  expect(
    new URLSearchParams(
      state.requests.filter((row) => row.path === "/event/events").at(-1).query,
    ).getAll("entryName"),
  ).toEqual(["CREATED"]);
  await page.getByRole("tab", { name: /DATA_MIGRATION/ }).focus();
  await page.keyboard.press("Home");
  await expect(page.getByRole("tab", { name: /^All/ })).toBeFocused();
  await noOverflow(page);
  await page.screenshot({
    path: "verification/audit-fixture-desktop.png",
    fullPage: true,
  });
  expect(state.errors).toEqual([]);
  expect(state.requests.every((row) => row.method === "GET")).toBe(true);
});

test("audit metadata, search and entry failures provide independent retries", async ({
  page,
}) => {
  const state = await fixture(page, {
    metadataFail: 1,
    searchFail: 1,
    entryFail: 1,
  });
  await expect(page.getByRole("alert")).toContainText(
    "Metadata fixture unavailable",
  );
  await expect(
    page.getByRole("button", { name: "Search", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Coba lagi", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Search", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Audit search fixture unavailable",
  );
  await page.getByRole("button", { name: "Coba lagi", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Audit entries fixture unavailable",
  );
  await page.getByRole("button", { name: "Coba lagi", exact: true }).click();
  await expect(entryTable(page).locator("tbody tr")).toHaveCount(3);
  expect(state.counts).toEqual({ metadata: 2, search: 2, entries: 2 });
  expect(state.errors).toEqual([]);
});

test("schedule parity supports column filters, API filter queries, row menu and keyboard Gantt detail", async ({
  page,
}) => {
  const state = await fixture(page, { route: "dailyschedule" });
  const table = page.getByRole("table", {
    name: "Scheduled events",
    exact: true,
  });
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await page.getByLabel("Filter name", { exact: true }).fill("Settlement");
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await page.getByLabel("Filter name", { exact: true }).fill("");
  await page.getByLabel("Schedule date", { exact: true }).fill("2026-10-21");
  await page.getByRole("button", { name: "Status", exact: true }).click();
  await page.getByRole("checkbox", { name: "DONE", exact: true }).uncheck();
  await page.getByRole("button", { name: "OK", exact: true }).click();
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect
    .poll(
      () =>
        state.requests.filter(
          (row) => row.path === "/dailyschedule/event/scheduled",
        ).length,
    )
    .toBe(2);
  const query = new URLSearchParams(
    state.requests
      .filter((row) => row.path === "/dailyschedule/event/scheduled")
      .at(-1).query,
  );
  expect(query.get("_scheduleday")).toBe("20261021");
  expect(query.get("Istatus").split(",")).not.toContain("DONE");
  const trigger = page.getByRole("button", {
    name: "Aksi event Settlement",
    exact: true,
  });
  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.getByRole("menuitem", { name: "Details…", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("rowheader", { name: "Start of day", exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("cell", { name: "11700", exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Tutup dialog", exact: true })
    .click();
  await page.getByLabel("Gantt chart", { exact: true }).check();
  await expect(
    page.getByRole("region", {
      name: "Gantt chart Daily Schedule",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Detail jadwal Settlement", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Tutup dialog", exact: true })
    .click();
  await noOverflow(page);
  await page.screenshot({
    path: "verification/schedule-fixture-desktop.png",
    fullPage: true,
  });
  expect(state.errors).toEqual([]);
  expect(state.requests.every((row) => row.method === "GET")).toBe(true);
});

test("narrow operations keep multi-filters visible, audit details and timeline within the viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await fixture(page);
  await expect(
    page.getByRole("button", { name: "Search", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Event type", exact: true }).click();
  const options = page.getByRole("group", {
    name: "Pilihan Event type",
    exact: true,
  });
  await expect(options).toBeVisible();
  const bounds = await options.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  await page
    .getByRole("checkbox", { name: "WEB_REQUEST", exact: true })
    .check();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Event type", exact: true }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(auditTable(page).locator("tbody tr")).toHaveCount(1);
  await entryTable(page)
    .getByRole("button", { name: "Lihat data", exact: true })
    .click();
  await expect(page.getByRole("dialog").locator(".ops-data")).toContainText(
    "[disamarkan]",
  );
  await noOverflow(page);
  await page.screenshot({
    path: "verification/audit-fixture-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Tutup dialog", exact: true }).click();
  await page.getByRole("button", { name: "Buka menu", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Menu navigasi", exact: true })
    .getByRole("button", { name: "Daily Schedule", exact: true })
    .click();
  await expect(
    page.getByRole("table", { name: "Scheduled events", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Gantt chart", { exact: true }).check();
  await expect(
    page.getByRole("region", {
      name: "Gantt chart Daily Schedule",
      exact: true,
    }),
  ).toBeVisible();
  await noOverflow(page);
  await page.screenshot({
    path: "verification/schedule-fixture-mobile.png",
    fullPage: true,
  });
  expect(state.errors).toEqual([]);
  expect(state.requests.every((row) => row.method === "GET")).toBe(true);
});

test("audit on the production API has every filter and shows the event list", async ({
  page,
}) => {
  const { requests, errors } = await fixture(page, { rust: true });
  for (const label of [
    "From",
    "To",
    "User",
    "Event name",
    "Participant",
    "Business ID",
    "Entity type",
    "Event ID",
    "Limit",
  ])
    await expect(page.getByLabel(label, { exact: true }).first()).toBeVisible();
  for (const name of ["Event type", "Entry name"])
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(auditTable(page).locator("tbody tr")).toHaveCount(2);
  for (const column of ["Type", "Name", "Timestamp", "User", "Participant"])
    await expect(
      auditTable(page).getByRole("columnheader", { name: column }),
    ).toBeVisible();
  await auditTable(page)
    .getByRole("button", { name: "Import portfolio", exact: true })
    .click();
  await expect(entryTable(page)).toContainText("Portfolio Import");
  for (const column of [
    "Name",
    "Timestamp",
    "Business ID",
    "Entity type",
    "Version",
    "Data",
  ])
    await expect(
      entryTable(page).getByRole("columnheader", { name: column }),
    ).toBeVisible();
  await page.getByLabel("Event ID", { exact: true }).fill("audit-b");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(auditTable(page).locator("tbody tr")).toHaveCount(1);
  expect(
    requests.filter((row) => row.path === "/event/events").length,
  ).toBeGreaterThan(1);
  expect(errors).toEqual([]);
});
