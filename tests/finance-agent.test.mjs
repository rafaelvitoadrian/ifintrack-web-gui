import test from "node:test";
import assert from "node:assert/strict";
import {
  agentFetch,
  readAgentResponse,
} from "../src/services/finance-agent.js";
import { handleRequest } from "../cloudflare/worker.js";

test("agent history uses only same-origin transport and per-request session headers", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return Response.json({ threads: [] });
  };
  const session = { host: "https://finance.example", token: "fixture-token" };
  const result = await agentFetch(session, "/threads");
  assert.deepEqual(result, { threads: [] });
  assert.equal(requests[0].url, "/__akun/agent/threads");
  assert.equal(requests[0].options.credentials, "omit");
  assert.equal(requests[0].options.cache, "no-store");
  assert.equal(
    requests[0].options.headers.Authorization,
    "Bearer fixture-token",
  );
  assert.equal(requests[0].options.headers["x-akun-target"], session.host);
  assert.ok(requests[0].options.signal instanceof AbortSignal);
});

test("agent failures give actionable errors for HTML, invalid JSON and expired sessions", async () => {
  await assert.rejects(
    readAgentResponse(new Response("<html>gateway</html>", { status: 502 })),
    (error) => error.status === 502 && /HTTP 502/.test(error.message),
  );
  await assert.rejects(
    readAgentResponse(
      Response.json({ error: "unauthorized" }, { status: 401 }),
    ),
    (error) => error.status === 401 && /masuk kembali/i.test(error.message),
  );
  await assert.rejects(
    readAgentResponse(
      Response.json(
        { error: "Server belum diizinkan", code: "BACKEND_FORBIDDEN" },
        { status: 403 },
      ),
    ),
    (error) => error.status === 403 && error.code === "BACKEND_FORBIDDEN",
  );
  await assert.rejects(readAgentResponse(Response.json(null)), /Data asisten/);
  await assert.rejects(readAgentResponse(Response.json([])), /Data asisten/);
});

test("network failure remains recoverable without leaking session credentials", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async () => {
    throw new TypeError("private network failure with fixture-token");
  };
  await assert.rejects(
    agentFetch(
      { host: "https://finance.example", token: "fixture-token" },
      "/threads",
    ),
    (error) =>
      /Gunakan chat lama|gunakan chat lama/.test(error.message) &&
      !error.message.includes("fixture-token"),
  );
});

test("Pages agent route forwards to explicit service binding and never the arbitrary backend proxy", async () => {
  const request = new Request(
    "https://fintrack-new-gen.pages.dev/__akun/agent/threads",
    {
      headers: {
        Authorization: "Bearer fixture-token",
        "x-akun-target": "https://finance.example",
      },
    },
  );
  let received;
  const result = await handleRequest(
    request,
    {
      AKUN_MASTRA_ENABLED: "true",
      FINANCE_AGENT: {
        fetch: async (incoming) => {
          received = incoming;
          return Response.json({ threads: [] });
        },
      },
    },
    () => {
      throw new Error("Must not serve assets");
    },
  );
  assert.equal(result.status, 200);
  assert.equal(received, request);
  assert.equal(received.headers.get("Authorization"), "Bearer fixture-token");
  for (const env of [
    {},
    { AKUN_MASTRA_ENABLED: "true" },
    { AKUN_MASTRA_ENABLED: "true", FINANCE_AGENT: {} },
    {
      AKUN_MASTRA_ENABLED: "false",
      FINANCE_AGENT: {
        fetch() {
          throw new Error("Must stay disabled");
        },
      },
    },
  ]) {
    const unavailable = await handleRequest(request, env, () => {
      throw new Error("Must not serve assets");
    });
    assert.equal(unavailable.status, 503);
    assert.match((await unavailable.json()).error, /chat lama/);
  }
});

test("Pages announces agent mode only with an enabled and usable binding", async () => {
  const assets = () =>
    new Response("<html><!--AKUN_RUNTIME--></html>", {
      headers: { "Content-Type": "text/html" },
    });
  for (const binding of [undefined, {}, { fetch() {} }]) {
    const response = await handleRequest(
      new Request("https://fintrack-new-gen.pages.dev/"),
      { AKUN_MASTRA_ENABLED: "true", FINANCE_AGENT: binding },
      assets,
    );
    const html = await response.text();
    assert.equal(
      html.includes('"agentEnabled":true'),
      typeof binding?.fetch === "function",
    );
  }
});
