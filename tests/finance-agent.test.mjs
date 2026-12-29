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
      AKUN_AGENT_PROXY: "binding",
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
    { AKUN_MASTRA_ENABLED: "true", AKUN_AGENT_PROXY: "binding" },
    {
      AKUN_MASTRA_ENABLED: "true",
      AKUN_AGENT_PROXY: "binding",
      FINANCE_AGENT: {},
    },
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
      {
        AKUN_MASTRA_ENABLED: "true",
        AKUN_AGENT_PROXY: "binding",
        FINANCE_AGENT: binding,
      },
      assets,
    );
    const html = await response.text();
    assert.equal(
      html.includes('"agentEnabled":true'),
      typeof binding?.fetch === "function",
    );
  }
});

test("Pages sends chat to the owner's own Tebby address without cookies or foreign origins", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response("data: hi\n\n", {
      headers: { "Content-Type": "text/event-stream", "Set-Cookie": "a=b" },
    });
  };
  const env = {
    AKUN_MASTRA_ENABLED: "true",
    AKUN_AGENT_PROXY: "https://tebby.example/",
    FINANCE_AGENT: {
      fetch() {
        throw new Error("Must use the configured address");
      },
    },
  };
  const ask = (headers = {}, environment = env) =>
    handleRequest(
      new Request("https://fintrack.example/__akun/agent/chat?x=1", {
        method: "POST",
        body: "{}",
        headers: {
          Authorization: "Bearer fixture-token",
          "x-akun-target": "https://finance.example",
          "x-other": "private",
          Cookie: "session=private",
          ...headers,
        },
      }),
      environment,
      () => {
        throw new Error("Must not serve assets");
      },
    );
  const response = await ask({ Origin: "https://fintrack.example" });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "data: hi\n\n");
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(calls[0].url, "https://tebby.example/__akun/agent/chat?x=1");
  assert.equal(calls[0].options.redirect, "manual");
  assert.deepEqual([...calls[0].options.headers.keys()].sort(), [
    "authorization",
    "content-type",
    "x-akun-target",
  ]);
  assert.equal((await ask({ Origin: "https://evil.example" })).status, 403);
  await ask({}, { AKUN_MASTRA_ENABLED: "true" });
  assert.equal(
    calls.pop().url,
    "https://ai-ifintrack.rafaelvito.online/__akun/agent/chat?x=1",
  );
  for (const address of [
    "http://tebby.example",
    "https://user:pw@tebby.example",
    "https://tebby.example/path",
    "tebby",
  ])
    assert.equal(
      (await ask({}, { ...env, AKUN_AGENT_PROXY: address })).status,
      503,
      address,
    );
  assert.equal(calls.length, 1);
  globalThis.fetch = async () =>
    new Response(null, {
      status: 302,
      headers: { Location: "https://x.example" },
    });
  assert.equal((await ask()).status, 502);
  globalThis.fetch = async () => {
    throw new TypeError("private failure");
  };
  const down = await ask();
  assert.equal(down.status, 502);
  assert.match((await down.json()).error, /chat lama/);
});
