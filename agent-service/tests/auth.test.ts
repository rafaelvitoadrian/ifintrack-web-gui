import test from "node:test";
import assert from "node:assert/strict";
import {
  verifySession,
  createFinanceClient,
  requestOptions,
} from "../src/financial-tracker.js";
import {
  allowedTarget,
  checkOrigin,
  boundedJson,
  localRateLimiter,
} from "../src/security.js";
const signal = () => AbortSignal.timeout(10000);
test("server adapter bypasses only real ngrok domains without changing the original API client", () => {
  assert.equal(
    requestOptions("https://example.ngrok-free.app", "opaque").headers[
      "ngrok-skip-browser-warning"
    ],
    "1",
  );
  assert.equal(
    requestOptions("https://example.ngrok-free.app.evil.invalid", "opaque")
      .headers["ngrok-skip-browser-warning"],
    undefined,
  );
});
test("server session identity comes from authenticated principal, not client data or decoded JWT", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async (_url, options) => {
    assert.equal(
      (options?.headers as any).Authorization,
      "Bearer opaque-token",
    );
    return new Response("vito", {
      headers: { "content-type": "application/xml" },
    });
  };
  const session = await verifySession(
    "https://backend.invalid",
    "opaque-token",
    signal(),
  );
  assert.equal(session.principal, "vito");
  assert.match(session.resource, /^[a-f0-9]{64}$/);
  const another = await verifySession(
    "https://another.invalid",
    "opaque-token",
    signal(),
  );
  assert.notEqual(session.resource, another.resource);
});
test("invalid credentials and HTML login pages fail closed", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  for (const [body, status] of [
    ["no", 401],
    ["no", 403],
    ["<html>login</html>", 200],
  ] as const) {
    globalThis.fetch = async () => new Response(body, { status });
    await assert.rejects(
      verifySession("https://backend.invalid", "bad", signal()),
      (error: any) => error.status === 401,
    );
  }
});
test("existing integration keeps concurrent tokens/hosts separate and verifies account ownership", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const observed: string[] = [];
  globalThis.fetch = async (url, options) => {
    const token = String((options?.headers as any).Authorization);
    observed.push(`${new URL(String(url)).hostname}:${token}`);
    return Response.json({ data: [{ id: token.endsWith("a") ? 1 : 2 }] });
  };
  const a = createFinanceClient(
    { target: "https://a.invalid", token: "a", resource: "a", principal: "a" },
    signal(),
  );
  const b = createFinanceClient(
    { target: "https://b.invalid", token: "b", resource: "b", principal: "b" },
    signal(),
  );
  await Promise.all([a.accounts(), b.accounts()]);
  assert.deepEqual(observed.sort(), [
    "a.invalid:Bearer a",
    "b.invalid:Bearer b",
  ]);
  await assert.rejects(a.transactions(2), (error: any) => error.status === 403);
});
test("foreign or unidentifiable transaction rows cannot enter tools", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async (url) =>
    Response.json({
      data: String(url).endsWith("/akunkeuangan")
        ? [{ id: 1 }]
        : [{ id: 2, idAkunKeuangan: 2 }],
    });
  const client = createFinanceClient(
    { target: "https://a.invalid", token: "a", resource: "a", principal: "a" },
    signal(),
  );
  await assert.rejects(
    client.transactions(1),
    (error: any) => error.code === "DATA_OWNERSHIP",
  );
});
test("backend allowlist and origin validation reject arbitrary hosts and credential-bearing URLs", () => {
  const env = { AGENT_ALLOWED_BACKENDS: "https://backend.invalid" };
  assert.equal(
    allowedTarget("https://backend.invalid/", env),
    "https://backend.invalid",
  );
  for (const target of [
    "https://evil.invalid",
    "https://u:p@backend.invalid",
    "https://backend.invalid/path",
    "https://backend.invalid?q=x",
  ])
    assert.throws(() => allowedTarget(target, env));
  assert.throws(() =>
    checkOrigin(
      new Request("https://app.invalid/chat", {
        headers: { Origin: "https://evil.invalid" },
      }),
      {},
    ),
  );
});
test("streamed input is byte-bounded and rate limits are isolated by resource", async () => {
  await assert.rejects(
    boundedJson(
      new Request("http://local/chat", {
        method: "POST",
        body: "x".repeat(40_000),
      }),
    ),
    (error: any) => error.status === 413,
  );
  const limiter = localRateLimiter(1);
  await limiter("a");
  await limiter("b");
  await assert.rejects(limiter("a"), (error: any) => error.status === 429);
});
