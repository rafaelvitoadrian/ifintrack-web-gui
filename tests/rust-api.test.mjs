import test from "node:test";
import assert from "node:assert/strict";
import { API } from "../src/services/api.js";
import { defaultApi, productionApi } from "../src/services/backend.js";
import { installPermissionPolicy } from "../src/services/authorization.js";
import { updateSession } from "../src/store/session.js";
import { handleRequest } from "../cloudflare/worker.js";
import { uploadDocument } from "../src/services/finance-agent.js";

function mock(t, fetch) {
  const previous = globalThis.fetch;
  globalThis.fetch = fetch;
  t.after(() => {
    globalThis.fetch = previous;
  });
}

test("Pages replaces the retired LAN default but preserves a custom API", async () => {
  assert.equal(defaultApi("https://example.org"), "https://example.org");
  const response = await handleRequest(
    new Request("https://ui.example/"),
    { AKUN_API_HOST: "http://192.168.100.210:9090" },
    () =>
      new Response("<!--AKUN_RUNTIME-->", {
        headers: { "Content-Type": "text/html" },
      }),
  );
  assert.ok(
    (await response.text()).includes("https://api-ifintrack.rafaelvito.online"),
  );
});

test("readiness uses a public GET without spending a login attempt", async (t) => {
  updateSession({ host: productionApi, token: "fixture" });
  mock(t, async (url, opts) => {
    assert.equal(url, productionApi + "/health/ready");
    assert.equal(opts.method, "GET");
    assert.equal(opts.headers.Authorization, undefined);
    return Response.json({ status: "UP" });
  });
  assert.equal((await API.ping(productionApi)).reachable, true);
  globalThis.fetch = async () => Response.json({ status: "DOWN" });
  await assert.rejects(API.health(productionApi), /belum siap/);
});

test("user updates require Approve and never include the admin password on a reset", async (t) => {
  let approve = false;
  t.after(
    installPermissionPolicy(({ requirements }) =>
      requirements.every(
        ([menu, level]) => menu === "users" && (level !== "approve" || approve),
      ),
    ),
  );
  const bodies = [],
    logs = [];
  t.after(API.onLog((entry) => logs.push(entry)));
  mock(t, async (url, opts) => {
    bodies.push(JSON.parse(opts.body));
    return Response.json({ ident: 1 });
  });
  await assert.rejects(API.changeUserPassword(1, "replacement-pass"), {
    code: "FRONTEND_PERMISSION_DENIED",
  });
  approve = true;
  await API.changeUserPassword(1, "replacement-pass", {
    currentPassword: "current-pass",
  });
  await API.changeUserPassword(2, "reset-password");
  assert.deepEqual(bodies, [
    {
      identUser: 1,
      newPassword: "replacement-pass",
      currentPassword: "current-pass",
    },
    { identUser: 2, newPassword: "reset-password" },
  ]);
  assert.doesNotMatch(
    JSON.stringify(logs),
    /current-pass|replacement-pass|reset-password/,
  );
});

test("only a revoked active session causes a logout", async (t) => {
  let expired = 0;
  t.after(API.onSessionExpired(() => expired++));
  updateSession({ host: productionApi, token: "active" });
  mock(t, async () => new Response(null, { status: 401 }));
  await assert.rejects(API.login(productionApi, "user", "test"));
  await assert.rejects(API.whoami({ host: "https://different.invalid" }));
  assert.equal(expired, 0);
  await assert.rejects(API.whoami());
  assert.equal(expired, 1);
});

test("Tebby receives raw attachment bytes, removes unreadable drafts and limits uploads", async (t) => {
  const session = { token: "test", host: productionApi };
  const file = new File(["content"], "Bukti uji.pdf", {
    type: "application/pdf",
  });
  const requests = [];
  mock(t, async (url, opts) => {
    requests.push([url, opts.method]);
    if (opts.method === "DELETE") return new Response(null, { status: 204 });
    assert.equal(opts.body, file);
    assert.equal(opts.headers["x-file-name"], "Bukti%20uji.pdf");
    assert.equal(opts.headers["Content-Type"], file.type);
    assert.equal(opts.headers["x-akun-target"], productionApi);
    return Response.json({ ready: false, id: "doc" });
  });
  await assert.rejects(uploadDocument(session, "thread", file), /hasil pindai/);
  await assert.rejects(
    uploadDocument(session, "thread", { size: 6 * 1024 * 1024 }),
    /5 MB/,
  );
  assert.deepEqual(requests, [
    ["/__akun/agent/threads/thread/attachments", "POST"],
    ["/__akun/agent/threads/thread/attachments/doc", "DELETE"],
  ]);
});
