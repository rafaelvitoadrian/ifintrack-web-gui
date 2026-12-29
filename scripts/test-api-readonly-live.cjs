// Opt-in real API contract checks. Only login POSTs and documented read GETs.
// No replay, financial CRUD, user mutation or schedule action is executed.
const fs = require("node:fs");
const path = require("node:path");

(async () => {
  if (!process.env.AKUN_TEST_IDENTITY || !process.env.AKUN_TEST_PASSWORD)
    throw new Error("Set test identity/password in the process environment.");
  const { API } = await import("../src/services/api.js");
  const { CFG } = await import("../src/services/config.js");
  const { updateSession } = await import("../src/store/session.js");
  const host = process.env.AKUN_TEST_HOST || "http://192.168.100.210:9090";
  const report = {
    host,
    readOnly: true,
    checkedAt: new Date().toISOString(),
    checks: [],
  };
  const options = { timeout: 20000 };
  const login = await API.login(
    host,
    process.env.AKUN_TEST_IDENTITY,
    process.env.AKUN_TEST_PASSWORD,
    false,
  );
  updateSession({
    host,
    token: login.token,
    identity: process.env.AKUN_TEST_IDENTITY,
    dailyScheduleHost:
      process.env.AKUN_TEST_SCHEDULE_HOST || CFG.dailySchedule.defaultHost,
  });
  report.checks.push({ name: "login", status: 200, ok: true });
  async function read(name, loader) {
    try {
      const result = await loader();
      const data =
        result && !Array.isArray(result) && Object.hasOwn(result, "data")
          ? result.data
          : result;
      report.checks.push({
        name,
        status: result?.status || 200,
        ok: true,
        rows: API.rowsOf(data).length,
      });
      return data;
    } catch (error) {
      report.checks.push({ name, status: error.status || 0, ok: false });
      return null;
    }
  }
  const accounts = await read("accounts", () => API.listAkun(options));
  const first = accounts?.[0];
  if (first?.id != null) {
    await read("account-detail", () => API.getAkun(first.id, options));
    await read("categories", () => API.listKategori(first.id, options));
    await read("transactions", () => API.listTransaksi(first.id, options));
  }
  for (const [name, method] of [
    ["users", "listUsers"],
    ["roles", "getAllUserRoles"],
    ["auth-levels", "getAuthLevels"],
    ["access-levels", "getAccessLevels"],
    ["permission-functions", "getPermissionFunctions"],
    ["permission-profiles", "getAuthorizedPermissionProfiles"],
  ])
    await read(name, () => API[method](options));
  const eventTypes = await read("audit-event-types", () =>
    API.auditEventTypes(options),
  );
  const entryNames = await read("audit-entry-names", () =>
    API.auditEventEntryNames(options),
  );
  if (Array.isArray(eventTypes) && Array.isArray(entryNames)) {
    const now = new Date();
    const events = await read("audit-events", () =>
      API.auditEvents(
        {
          from: new Date(now.getTime() - 86400000).toISOString(),
          to: now.toISOString(),
          limit: 20,
        },
        { eventTypes, entryNames },
        options,
      ),
    );
    const event = API.rowsOf(events)[0];
    if (event?.id != null || event?.eventId != null)
      await read("audit-event-entries", () =>
        API.eventEntries(event.eventId ?? event.id, {
          ...options,
          query: { limit: 20 },
        }),
      );
  }
  const gate = await read("schedule-ping", () =>
    API.pingDailySchedule(options),
  );
  if (gate) {
    await read("schedule-business-services", () =>
      API.listBusinessServices(options),
    );
    await read("schedule-actions-catalog", () =>
      API.listDailyScheduleEventActions(options),
    );
    const day = new Date().toLocaleDateString("en-CA", {
      timeZone: "Asia/Jakarta",
    });
    await read("schedule-events", () =>
      API.listScheduledEvents(
        {
          scheduleDay: day,
          statuses: CFG.dailySchedule.statuses.map((row) => row.value),
          businessService: CFG.dailySchedule.businessServiceId,
          maxItems: 20,
        },
        options,
      ),
    );
  }
  report.passed = report.checks.every((row) => row.ok);
  fs.writeFileSync(
    path.resolve(__dirname, "../verification/api-readonly-live.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report));
  if (!report.passed) process.exitCode = 1;
})().catch(() => {
  console.error(
    "Live API verification stopped; credentials, tokens and response bodies were not logged.",
  );
  process.exitCode = 1;
});
