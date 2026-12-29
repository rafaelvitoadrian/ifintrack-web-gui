import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Payload } from "../src/utils/payload.js";
import { summarize, effectiveCategoryType } from "../src/utils/report.js";
import { transactionPayload } from "../src/utils/transactions.js";
import {
  initialTabs,
  tabsReducer,
  normalizeTabs,
  isRouteVisible,
} from "../src/utils/tabs.js";
import { applyBusinessServiceFilter, sortRows } from "../src/utils/schedule.js";
import { API } from "../src/services/api.js";
import { installPermissionPolicy } from "../src/services/authorization.js";
// These tests inspect payload/transport as an authorized operator. Denials are tested separately.
installPermissionPolicy(() => true);
import { updateSession, tokenInfo } from "../src/store/session.js";

test("HTML interstitials and malformed JSON are errors rather than empty dashboard data", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  for (const [body, type] of [
    ["<!DOCTYPE html><html><body>Visit site</body></html>", "text/html"],
    ["<html>Visit site</html>", "text/plain"],
    ['{"data":', "application/json"],
  ]) {
    globalThis.fetch = async () =>
      new Response(body, { headers: { "Content-Type": type } });
    await assert.rejects(
      API.listAkun(),
      (error) =>
        error.code === "INVALID_API_RESPONSE" &&
        /HTML|JSON/.test(error.message),
    );
  }
  globalThis.fetch = async () => Response.json({ data: [] });
  assert.deepEqual(
    await API.listAkun(),
    [],
    "a real empty account list remains valid",
  );
});

test("lifecycle create omits identity; update uses master and latest revision", () => {
  const created = Payload.akunCreate({
    name: " Kas ",
    accountType: "85",
    activationType: 1,
    saldo: 900,
    idUser: 7,
  });
  assert.deepEqual(created, {
    name: "Kas",
    accountType: 85,
    lifecycleEntity: { activationType: { identActivationType: 1 } },
  });
  const updated = Payload.akunUpdate(
    { id: 8, identRevision: 17 },
    { name: "Baru", activationType: 4 },
  );
  assert.equal(updated.lifecycleEntity.identEntity, 8);
  assert.equal(updated.lifecycleEntity.identRevision, 17);
  assert.equal(updated.lifecycleEntity.activationType.identActivationType, 4);
  assert.throws(() => Payload.akunUpdate({}, { name: "x" }));
  assert.throws(() => Payload.userCreate({ email: "x" }));
});
test("report honors category type, fallback, duplicate category names and inclusive empty months", () => {
  const categories = [
    { id: 1, category_name: "Sama", category_type: 2 },
    { id: 2, category_name: "Sama", category_type: 2 },
  ];
  const rows = [
    {
      id: 1,
      jenis: 1,
      nominal: "100",
      category: { id: 1 },
      transactionDate: "2026-01-01T12:00:00",
    },
    {
      id: 2,
      jenis: 2,
      nominal: 50,
      category: { id: 2 },
      transactionDate: "2026-03-01T12:00:00",
    },
    { id: 3, jenis: 1, nominal: 300, category: null, transactionDate: null },
  ];
  const model = summarize({}, rows, categories, {
    from: "2026-01-01",
    to: "2026-03-31",
  });
  assert.equal(model.income, 300);
  assert.equal(model.expense, 150);
  assert.equal(model.categoryTypeMismatches, 1);
  assert.equal(model.avgMonthlyExpense, 50);
  assert.equal(model.expenseCategoryRows.length, 2);
  assert.equal(model.incomeCategoryRows[0].unclassified, true);
  assert.equal(
    effectiveCategoryType(
      rows[0],
      new Map(categories.map((row) => [row.id, row])),
    ),
    2,
  );
});
test("transaction payload excludes immutable references on update", () => {
  const values = {
    name: " Gaji ",
    description: "",
    jenis: "1",
    nominal: "1234.5",
    transactionDate: "2026-10-16T10:15",
    category_id: "2",
    externalreference: "doc-1",
    internalreference: "immutable",
  };
  const created = transactionPayload(values, 4);
  assert.equal(created.transactionDate, "2026-10-16T10:15:00");
  assert.equal(created.externalreference, "doc-1");
  assert.equal(created.nominal, 1234.5);
  const updated = transactionPayload(values, 4, { id: 8 });
  assert.equal(updated.id, 8);
  assert.equal("externalreference" in updated, false);
  assert.equal("internalreference" in updated, false);
});
test("tabs isolate accounts, persist shape and keep last tab usable", () => {
  let state = tabsReducer(initialTabs, { type: "account", id: 9 });
  state = tabsReducer(state, { type: "new" });
  assert.equal(state.tabs[1].akunId, null);
  assert.equal(state.tabs[0].akunId, 9);
  for (let i = 0; i < 20; i++) state = tabsReducer(state, { type: "new" });
  assert.equal(state.tabs.length, 12);
  for (const tab of [...state.tabs])
    state = tabsReducer(state, { type: "close", id: tab.id });
  assert.equal(state.tabs.length, 1);
  assert.equal(state.tabs[0].akunId, null);
  assert.deepEqual(
    normalizeTabs({ tabs: [{ id: 1, route: "unknown" }] }),
    initialTabs,
  );
});
test("known routes are independent of build mode; session grants gate rendering", () => {
  for (const route of [
    "integrasi",
    "audit",
    "fileupload",
    "users",
    "userroles",
    "apidocs",
  ])
    assert.equal(isRouteVisible(route), true);
  assert.equal(isRouteVisible("transaksi"), true);
  const saved = normalizeTabs({
    activeId: 2,
    tabs: [
      { id: 1, route: "dashboard" },
      { id: 2, route: "integrasi" },
    ],
  });
  assert.deepEqual(
    saved.tabs.map((tab) => tab.route),
    ["dashboard", "integrasi"],
  );
  assert.equal(saved.activeId, 2);
  assert.equal(
    tabsReducer(saved, { type: "navigate", route: "audit" }).tabs[0].route,
    "dashboard",
  );
});
test("Daily Schedule text parser preserves commas, integer IDs and truncated columns", () => {
  const data =
    "Name=id;Type=4\tName=name;Type=1\tName=business_service;Type=4\n2\tDo, this\t1\n3\tOther";
  assert.deepEqual(API.parseColumnarText(data), [
    { id: 2, name: "Do, this", business_service: 1 },
    { id: 3, name: "Other", business_service: "" },
  ]);
  assert.equal(API.toScheduleDay("2026-10-16"), "20261016");
  assert.deepEqual(
    applyBusinessServiceFilter([{ id: 1 }, { id: 2 }], 1).visible,
    [{ id: 1 }, { id: 2 }],
  );
  assert.deepEqual(
    applyBusinessServiceFilter(
      [{ business_service: 1 }, { business_service: 2 }],
      "1",
    ).visible,
    [{ business_service: 1 }],
  );
  assert.equal(
    sortRows([{ name: "" }, { name: "B" }, { name: "A" }], {
      key: "name",
      dir: "desc",
    })[2].name,
    "",
  );
});
test("HTTP preserves form login, write lifecycle, schedule headers and safe logs", async () => {
  updateSession({
    token: "session-token",
    identity: "person@example.com",
    host: "http://example.test",
    dailyScheduleHost: "http://schedule.test",
  });
  const original = globalThis.fetch;
  const requests = [];
  const logs = [];
  const off = API.onLog((entry) => logs.push(entry));
  globalThis.fetch = async (url, options) => {
    requests.push({ url, ...options });
    if (String(url).endsWith("/api/v2/user"))
      return Response.json({
        data: [{ id: 7, username: "person", email: "person@example.com" }],
      });
    if (String(url).includes("/login"))
      return Response.json({ token: "private-token" });
    return Response.json({ ok: true });
  };
  try {
    await API.login(
      "http://example.test",
      "person@example.com",
      "secret",
      false,
    );
    assert.match(requests[0].headers["Content-Type"], /form-urlencoded/);
    assert.equal(requests[0].headers.Authorization, undefined);
    assert.equal(requests[0].body.get("email"), "person@example.com");
    assert.equal(logs[0].response.token, "[disamarkan]");
    await API.createAkun({ name: "Kas", accountType: 1 });
    assert.equal(requests[1].headers.Authorization, "Bearer session-token");
    assert.equal(
      JSON.parse(requests[1].body).lifecycleEntity.activationType
        .identActivationType,
      1,
    );
    await API.listScheduledEvents({
      scheduleDay: "2026-10-16",
      statuses: ["DONE"],
      businessService: 1,
    });
    const last = requests.at(-1);
    assert.equal(last.headers.Authorization, undefined);
    assert.equal(last.headers.user, "PERSON");
    assert.match(last.headers.filter, /EffectiveUserIdent:7/);
    assert.match(last.url, /_batch=5/);
    assert.match(last.url, /_scheduleday=20261016/);
    assert.match(last.url, /_business_service=1/);
    assert.equal(last.headers.Accept, undefined);
  } finally {
    globalThis.fetch = original;
    off();
  }
});
test("login recognizes the backend credential response without masking service failures", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      Response.json(
        { response: "Invalid user name/password" },
        { status: 400 },
      );
    await assert.rejects(
      API.login("http://example.test", "admin", "wrong", true),
      (error) => {
        assert.equal(error.code, "INVALID_CREDENTIALS");
        assert.match(error.message, /password salah/);
        assert.equal(error.status, 400);
        return true;
      },
    );
    globalThis.fetch = async () =>
      Response.json({ message: "Service unavailable" }, { status: 503 });
    await assert.rejects(
      API.login("http://example.test", "admin", "wrong", true),
      (error) => {
        assert.equal(error.code, undefined);
        assert.equal(error.status, 503);
        assert.equal(error.message, "Service unavailable");
        return true;
      },
    );
  } finally {
    globalThis.fetch = original;
  }
});
test("an empty account is null and Rust deletes only the requested user ID", async () => {
  const original = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, opts) => {
    requests.push(opts.method);
    if (opts.method === "DELETE") {
      assert.equal(new URL(url).pathname, "/api/v2/user/7");
      return Response.json(true);
    }
    return String(url).endsWith("/akunkeuangan/999")
      ? new Response("")
      : Response.json({
          id: 7,
          identRevision: 8,
          revisionState: { ready: true },
          revisionEffectiveFrom: "2026-01-01",
        });
  };
  try {
    assert.equal(await API.getAkun(999), null);
    await assert.rejects(API.deleteUser(8), /tidak sesuai/);
    assert.equal(requests.includes("DELETE"), false);
    assert.equal((await API.deleteUser(7)).data, true);
    assert.deepEqual(requests, ["GET", "GET", "GET", "DELETE"]);
  } finally {
    globalThis.fetch = original;
  }
});
test("JWT fallback expires after 120 minutes", () => {
  const info = tokenInfo({ token: "opaque", loginAt: "1000" });
  assert.equal(info.expiresAt.getTime(), 7201000);
});
test("semantic text colors meet AA on every panel in dark and light mode", () => {
  const luminance = (hex) => {
    const rgb = hex
      .replace("#", "")
      .match(/../g)
      .map((value) => parseInt(value, 16) / 255)
      .map((value) =>
        value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
      );
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  };
  const css = fs.readFileSync("src/styles/terminal.css", "utf8");
  const modes = [
    ...css.matchAll(/\.terminal(?:\[data-theme="light"\])?\s*\{([^}]+)\}/g),
  ]
    .filter((match) => /--bg:/.test(match[1]))
    .map((match) => {
      const tokens = Object.fromEntries(
        [...match[1].matchAll(/--([\w-]+):\s*(#[\da-f]+)/gi)].map((token) => [
          token[1],
          token[2].length === 4
            ? "#" +
              token[2]
                .slice(1)
                .split("")
                .map((char) => char + char)
                .join("")
            : token[2],
        ]),
      );
      return {
        backgrounds: ["bg", "panel", "raised", "hover"].map(
          (key) => tokens[key],
        ),
        colors: [
          "text",
          "muted",
          "accent",
          "positive",
          "negative",
          "focus",
        ].map((key) => tokens[key]),
      };
    });
  assert.equal(modes.length, 2);
  for (const mode of modes)
    for (const bg of mode.backgrounds)
      for (const text of mode.colors) {
        const a = luminance(bg);
        const b = luminance(text);
        const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        assert.ok(contrast >= 4.5, `${text} on ${bg}: ${contrast.toFixed(2)}`);
      }
});
test("application source has no manual DOM rendering or legacy dependencies", () => {
  function walk(path) {
    return fs
      .readdirSync(path, { withFileTypes: true })
      .flatMap((entry) =>
        entry.isDirectory()
          ? walk(`${path}/${entry.name}`)
          : [`${path}/${entry.name}`],
      );
  }
  for (const file of walk("src").filter((file) => /\.(jsx|js)$/.test(file))) {
    const source = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(
      source,
      /innerHTML|outerHTML|appendChild|removeChild|replaceChildren|document\.createElement|querySelector|dangerouslySetInnerHTML|\/legacy\//,
      file,
    );
    if (!file.endsWith("main.jsx"))
      assert.doesNotMatch(source, /document\.getElementById/, file);
  }
});
