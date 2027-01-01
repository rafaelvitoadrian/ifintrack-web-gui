import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../../cloudflare/worker.js";
test("UI Worker never sends agent traffic through the Financial Tracker proxy when disabled", async () => {
  const result = await handleRequest(
    new Request("https://app.invalid/__akun/agent/chat", { method: "POST" }),
    {},
    () => {
      throw new Error("not assets");
    },
  );
  assert.equal(result.status, 503);
});
test("UI Worker delegates streaming to its fixed service binding", async () => {
  const request = new Request("https://app.invalid/__akun/agent/chat", {
    method: "POST",
    headers: { Authorization: "Bearer fixture" },
    body: "{}",
  });
  const result = await handleRequest(
    request,
    {
      AKUN_MASTRA_ENABLED: "true",
      AKUN_AGENT_PROXY: "binding",
      FINANCE_AGENT: {
        fetch: async (forwarded: Request) => {
          assert.equal(forwarded, request);
          return new Response("data: test\n\n", {
            headers: { "Content-Type": "text/event-stream" },
          });
        },
      },
    },
    () => {
      throw new Error("not assets");
    },
  );
  assert.equal(result.headers.get("content-type"), "text/event-stream");
  assert.match(await result.text(), /data: test/);
});
