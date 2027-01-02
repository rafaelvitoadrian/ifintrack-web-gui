import test from "node:test";
import assert from "node:assert/strict";
import { API } from "../src/services/api.js";
import {
  installPermissionPolicy,
  assertRequestPermission,
} from "../src/services/authorization.js";
import {
  menuFunctions,
  permissionIndex,
  hasPermission,
  canViewRoute,
  needsAccounts,
  toolMenu,
} from "../src/utils/permissions.js";

const profile = (name, level, status = "Active") => ({
  userRoles: [
    {
      activationStatus: status,
      userRoleFunctions: [
        { function: { functionName: name }, accessLevel: level },
      ],
    },
  ],
});

test("business writes default to denied before permission initialization", () => {
  assert.throws(
    () => assertRequestPermission("POST", "/api/v1/akunkeuangan", {}),
    { code: "FRONTEND_PERMISSION_DENIED" },
  );
  assert.doesNotThrow(() =>
    assertRequestPermission("POST", "/api/v1/user/loginv2", {}),
  );
  assert.throws(
    () => assertRequestPermission("POST", "/api/v1/user/login", {}),
    { code: "FRONTEND_PERMISSION_DENIED" },
  );
});

test("denied mutations stop before fetch, including auth:false, GET replay and unknown writes", async (t) => {
  const restore = installPermissionPolicy(() => false);
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({});
  };
  t.after(() => {
    restore();
    globalThis.fetch = original;
  });
  for (const [method, path] of [
    ["POST", "/api/v1/akunkeuangan"],
    ["PUT", "/api/v2/user"],
    ["DELETE", "/api/v2/user/7"],
    ["GET", "/api/v1/integration/"],
    ["GET", "/api/v1/%69ntegration"],
    ["POST", "/fileupload/documents"],
    ["POST", "/unknown"],
  ]) {
    await assert.rejects(
      API.request(method, path, { auth: false }),
      (e) => e.code === "FRONTEND_PERMISSION_DENIED" && e.status === 403,
    );
  }
  assert.equal(calls, 0);
  await API.login("http://example.test", "operator", "example").catch(() => {});
  assert.equal(
    calls,
    1,
    "the public v2 login remains usable before grants load",
  );
});

test("request policy applies the resource grant and requires Approve for forced runs", () => {
  const index = permissionIndex([
    profile("AkunKeuangan", { ident: 3 }),
    profile("DailySchedule", { ident: 3 }),
    profile("UserRoleManagement", { ident: 3 }),
    profile("UserAccount", { ident: 4 }),
  ]);
  const restore = installPermissionPolicy(({ requirements }) =>
    requirements.every(([menu, level]) => hasPermission(index, menu, level)),
  );
  try {
    assert.doesNotThrow(() =>
      assertRequestPermission("POST", "/api/v1/akunkeuangan", {}),
    );
    assert.doesNotThrow(() =>
      assertRequestPermission("PUT", "/api/v2/user/update-user-role", {}),
    );
    assert.doesNotThrow(() =>
      assertRequestPermission(
        "POST",
        "/dailyschedule/scheduledEvent/triggerEvent",
        {},
      ),
    );
    assert.throws(
      () =>
        assertRequestPermission(
          "POST",
          "/dailyschedule/scheduledEvent/triggerEvent/forcedRun",
          {},
        ),
      { code: "FRONTEND_PERMISSION_DENIED" },
    );
    assert.doesNotThrow(() =>
      assertRequestPermission("PUT", "/api/v2/user", {}),
    );
  } finally {
    restore();
  }
});

test("a revoked policy cannot reuse prior permission", async (t) => {
  let allowed = true;
  const restore = installPermissionPolicy(() => allowed);
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ ok: true });
  };
  t.after(() => {
    restore();
    globalThis.fetch = original;
  });
  await API.request("PUT", "/api/v2/user", { json: {} });
  allowed = false;
  await assert.rejects(API.request("PUT", "/api/v2/user", { json: {} }), {
    code: "FRONTEND_PERMISSION_DENIED",
  });
  assert.equal(calls, 1);
});

test("menu functions preserve all 14 mappings from the supplied workbook", () => {
  assert.deepEqual(Object.values(menuFunctions), [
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
  ]);
});

test("all profiles and roles contribute their strongest active grant", () => {
  const index = permissionIndex([
    null,
    { userRoles: [null, { userRoleFunctions: [null] }] },
    profile("AkunKeuangan", { identAccessLevel: 2 }),
    profile("akUNkeuangan", { accessLevelName: "Initiate" }),
    profile("AkunKeuangan", { identAccessLevel: 4 }, "Deactivated"),
    {
      activationStatus: "Suspended",
      ...profile("UserAccount", { identAccessLevel: 4 }),
    },
    profile("Category", { identAccessLevel: 4 }),
  ]);
  assert.equal(hasPermission(index, "akun"), true);
  assert.equal(hasPermission(index, "akun", "initiate"), true);
  assert.equal(hasPermission(index, "akun", "approve"), false);
  assert.equal(hasPermission(index, "users"), false);
  assert.equal(hasPermission(index, "kategori", "approve"), true);
});

test("missing functions, missing levels and unknown routes never grant access", () => {
  const index = permissionIndex([
    profile("Transaction", {}),
    profile("OtherFunction", { accessLevelName: "Approve" }),
  ]);
  assert.equal(canViewRoute(index, "transaksi"), false);
  assert.equal(canViewRoute(index, "unknown"), false);
  assert.equal(hasPermission(index, "akun", "unknown"), false);
  assert.equal(needsAccounts(index), false);
  assert.equal(hasPermission(permissionIndex([]), "users"), false);
});

test("Approve includes Initiate and View; financial summaries require their data functions", () => {
  const index = permissionIndex(
    ["AkunKeuangan", "Category", "Transaction"].map((name) =>
      profile(name, { ident: 4 }),
    ),
  );
  for (const level of ["view", "initiate", "approve"])
    assert.equal(hasPermission(index, "akun", level), true);
  assert.equal(canViewRoute(index, "dashboard"), true);
  assert.equal(canViewRoute(index, "report"), true);
  assert.equal(
    canViewRoute(
      permissionIndex([profile("AkunKeuangan", { ident: 2 })]),
      "dashboard",
    ),
    false,
  );
  assert.equal(toolMenu("create_category"), "kategori");
  assert.equal(toolMenu("arbitrary_action"), undefined);
});

test("the upload page needs the same grants as the upload itself", () => {
  const level = (name) => ({ accessLevelName: name });
  const only = permissionIndex([profile("FileUpload", level("Approve"))]);
  assert.equal(canViewRoute(only, "fileupload"), false);
  const both = permissionIndex([
    profile("FileUpload", level("Approve")),
    profile("UserAccount", level("Approve")),
  ]);
  assert.equal(canViewRoute(both, "fileupload"), true);
});
