import test from "node:test";
import assert from "node:assert/strict";
import { API } from "../src/services/api.js";
import { defaultApi, productionApi } from "../src/services/backend.js";
import { installPermissionPolicy } from "../src/services/authorization.js";
import { updateSession } from "../src/store/session.js";
import { handleRequest } from "./worker.mjs";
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

test("users change only their own password, with the ID from their session", async (t) => {
  t.after(installPermissionPolicy(({ requirements }) => !requirements.length));
  const calls = [];
  mock(t, async (url, opts) => {
    calls.push([opts.method, new URL(url).pathname, opts.body]);
    return new Response("true", {
      headers: calls.length === 1 ? { "X-User-Id": "7" } : {},
    });
  });
  await API.changeOwnPassword("current-pass", "replacement-pass");
  assert.equal(calls[0][1], "/api/v1/akunkeuangan/test");
  assert.equal(calls[1][1], "/api/v2/user/change-password");
  assert.deepEqual(JSON.parse(calls[1][2]), {
    identUser: 7,
    newPassword: "replacement-pass",
    currentPassword: "current-pass",
  });
  // An older server does not say who the user is; nothing is changed then.
  await assert.rejects(API.changeOwnPassword("a", "b"), /belum mendukung/);
  assert.equal(calls.length, 3);
});

test("deleting reports why the server refused and needs its confirmation", async (t) => {
  t.after(installPermissionPolicy(() => true));
  let answer = () => Response.json(true);
  const paths = [];
  mock(t, async (url, opts) => {
    paths.push(`${opts.method} ${new URL(url).pathname}`);
    return answer();
  });
  await API.deleteTransaksi(3);
  await API.deleteKategori(4);
  await API.deleteAkun(5);
  assert.deepEqual(paths, [
    "DELETE /api/v1/transaksikeuangan/3",
    "DELETE /api/v1/category/4",
    "DELETE /api/v1/akunkeuangan/5",
  ]);
  await assert.rejects(API.deleteAkun("x"), /ID data tidak valid/);
  answer = () => Response.json({ error: "Conflict" }, { status: 409 });
  await assert.rejects(API.deleteKategori(4), /masih dipakai transaksi/);
  await assert.rejects(API.deleteAkun(5), /Hapus transaksinya dulu/);
  answer = () => new Response("");
  await assert.rejects(API.deleteTransaksi(3), /belum terkonfirmasi/);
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

test("DailySchedule Rust pins session requests to the scheduler and drops client identity hints", async (t) => {
  const env = {
    AKUN_DAILY_SCHEDULE_HOST: "https://scheduler.example",
    AKUN_DAILY_SCHEDULE_AUTH: "session",
    AKUN_API_HOST: "https://api.example",
  };
  let hits = 0;
  mock(t, async (url, opts) => {
    hits++;
    assert.equal(url, "https://scheduler.example/dailyschedule/ping");
    assert.equal(opts.headers.get("authorization"), "Bearer test");
    for (const name of ["user", "filter", "roles"]) assert.equal(opts.headers.has(name), false);
    assert.equal(opts.redirect, "manual");
    return new Response("pong");
  });
  const send = (host, path) => handleRequest(new Request("https://ui.example/__akun/" + path, {
    headers: { authorization: "Bearer test", "x-akun-target": host, user: "spoof", roles: "ADMIN", filter: "all" },
  }), env);
  assert.equal((await send(env.AKUN_API_HOST, "dailyschedule/ping")).status, 403);
  assert.equal((await send(env.AKUN_DAILY_SCHEDULE_HOST, "internal/claim")).status, 403);
  assert.equal(await (await send(env.AKUN_DAILY_SCHEDULE_HOST, "dailyschedule/ping")).text(), "pong");
  assert.equal(hits, 1);
});

test("production Pages pins account and schedule to the embedded API", async (t) => {
  const { onRequest } = await import("../functions/[[path]].js");
  const api = "https://zestful-analysis-production-66fdf71a.up.railway.app";
  const origin = "https://fintrack-new-gen.pages.dev";
  const send = (path, host = api) => onRequest({
    request: new Request(origin + "/__akun/" + path, {
      headers: { "x-akun-target": host, authorization: "Bearer test", roles: "spoof" },
    }),
    env: { AKUN_API_HOST: productionApi, AKUN_ALLOWED_BACKENDS: "https://custom.example" },
  });
  const paths = [];
  mock(t, async (url, opts) => {
    assert.equal(new URL(url).origin, api);
    assert.equal(opts.headers.get("authorization"), "Bearer test");
    if (url.includes("/dailyschedule/")) assert.equal(opts.headers.has("roles"), false);
    paths.push(new URL(url).pathname);
    return new Response("ok");
  });
  assert.equal((await send("api/v1/akunkeuangan/test")).status, 200);
  assert.equal((await send("dailyschedule/ping")).status, 200);
  assert.equal((await send("dailyschedule/ping", "https://custom.example")).status, 403);
  assert.equal((await send("dailyschedule/ping", productionApi)).status, 403);
  assert.deepEqual(paths, ["/api/v1/akunkeuangan/test", "/dailyschedule/ping"]);
});
