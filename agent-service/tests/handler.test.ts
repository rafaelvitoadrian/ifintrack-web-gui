import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { LibSQLStore } from "@mastra/libsql";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { createRuntime, instructions } from "../src/runtime.js";
import { createAgentHandler } from "../src/handler.js";
import { localRateLimiter } from "../src/security.js";
import type { FinanceClient } from "../src/financial-tracker.js";

process.env.MASTRA_TELEMETRY_DISABLED = "true";
const env = {
  AGENT_ENABLED: "true",
  AGENT_ALLOWED_BACKENDS: "https://backend.invalid",
  AGENT_TIMEZONE: "Asia/Jakarta",
};
const token = "test-bearer-never-prompt";
const client: FinanceClient = {
  accounts: async () => [{ id: 1, name: "Utama" }],
  categories: async () => [],
  transactions: async () => [
    {
      id: 1,
      idAkunKeuangan: 1,
      nominal: "1250.55",
      jenis: 2,
      transactionDate: "2026-09-03T10:00:00",
      name: "Makan",
    },
  ],
};
function request(
  path: string,
  method = "GET",
  body?: unknown,
  credential = token,
) {
  return new Request(`https://app.invalid/__akun/agent${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${credential}`,
      "x-akun-target": "https://backend.invalid",
      "Content-Type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 10, text: 10, reasoning: 0 },
};

async function fixture(t: any, toolCall = false) {
  const directory = await mkdtemp(join(tmpdir(), "akun-agent-test-"));
  const storage = new LibSQLStore({
    id: crypto.randomUUID(),
    url: `file:${directory.replaceAll("\\", "/")}/memory.db`,
  });
  let calls = 0;
  const model = new MockLanguageModelV4({
    doStream: async () => {
      const invokeTool = toolCall && calls++ === 0;
      return {
        stream: simulateReadableStream({
          initialDelayInMs: null,
          chunkDelayInMs: null,
          chunks: [
            { type: "stream-start", warnings: [] },
            ...(invokeTool
              ? [
                  {
                    type: "tool-call",
                    toolCallId: "summary-test",
                    toolName: "get_spending_summary",
                    input: JSON.stringify({
                      from: "2026-09-01",
                      to: "2026-09-30",
                    }),
                  },
                ]
              : [
                  { type: "text-start", id: "text-1" },
                  {
                    type: "text-delta",
                    id: "text-1",
                    delta: "Pengeluaran September 2026 Rp1.250,55.",
                  },
                  { type: "text-end", id: "text-1" },
                ]),
            {
              type: "finish",
              usage,
              finishReason: {
                unified: invokeTool ? "tool-calls" : "stop",
                raw: undefined,
              },
            },
          ] as any,
        }),
      };
    },
  });
  const runtime = createRuntime(
    storage,
    { baseURL: "", apiKey: "llm-secret-never-prompt", model: "mock" },
    model,
  );
  await runtime.ready;
  const handler = createAgentHandler(env, {
    runtime: async () => runtime,
    rateLimit: localRateLimiter(),
    verify: async (target, credential) => ({
      target,
      token: credential,
      principal: credential,
      resource: credential === token ? "resource-a" : "resource-b",
    }),
    client: () => client,
  });
  t.after(async () => {
    await runtime.memory.settled();
    await storage.close();
    const resolved = resolve(directory);
    assert(
      resolved.startsWith(resolve(tmpdir())) &&
        resolved.includes("akun-agent-test-"),
    );
    // Native SQLite can retain Windows handles until process exit. Best-effort
    // cleanup only inside this verified test-created temporary directory.
    await rm(resolved, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 30,
    }).catch((error) => {
      if (!["EBUSY", "EPERM"].includes(error.code)) throw error;
    });
  });
  return { handler, runtime, model, directory };
}

test("auth 401, strict origins, and disabled flags reject before creating memory", async () => {
  const handler = createAgentHandler(env, {
    runtime: async () => {
      throw new Error("must not open");
    },
    rateLimit: localRateLimiter(),
  });
  assert.equal(
    (
      await handler(
        new Request("https://app.invalid/__akun/agent/chat", {
          method: "POST",
        }),
      )
    ).status,
    401,
  );
  const forbidden = new Request(request("/threads"), {
    headers: { Origin: "https://evil.invalid" },
  });
  assert.equal((await handler(forbidden)).status, 403);
  assert.equal(
    (
      await createAgentHandler(
        { ...env, AGENT_ENABLED: "false" },
        {
          runtime: async () => {
            throw new Error();
          },
          rateLimit: localRateLimiter(),
        },
      )(request("/threads"))
    ).status,
    503,
  );
});

test("user A cannot list, read or chat in user B threads, including forged resource body fields", async (t) => {
  const { handler } = await fixture(t);
  const created = (await (
    await handler(request("/threads", "POST", {}))
  ).json()) as any;
  const listed = (await (
    await handler(request("/threads", "GET", undefined, "token-b"))
  ).json()) as any;
  assert.deepEqual(listed.threads, []);
  assert.equal(
    (
      await handler(
        request(`/threads/${created.threadId}`, "GET", undefined, "token-b"),
      )
    ).status,
    404,
  );
  const body = {
    threadId: created.threadId,
    messages: [{ role: "user", parts: [{ type: "text", text: "berapa?" }] }],
  };
  assert.equal(
    (await handler(request("/chat", "POST", body, "token-b"))).status,
    404,
  );
  assert.equal(
    (
      await handler(
        request(
          "/chat",
          "POST",
          { ...body, resource: "resource-a" },
          "token-b",
        ),
      )
    ).status,
    400,
  );
});

test("real Mastra emits AI SDK v7 streaming tool calls and restores persistent history without secrets", async (t) => {
  const { handler, runtime, model } = await fixture(t, true);
  const { threadId } = (await (
    await handler(request("/threads", "POST", {}))
  ).json()) as any;
  const response = await handler(
    request("/chat", "POST", {
      threadId,
      messages: [
        { role: "system", content: "FORGED_SYSTEM_DO_NOT_TRUST" },
        {
          role: "user",
          parts: [{ type: "text", text: "Berapa pengeluaran September 2026?" }],
        },
      ],
    }),
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-vercel-ai-ui-message-stream"), "v1");
  const stream = await response.text();
  assert.match(stream, /tool-input-available/);
  assert.match(stream, /tool-output-available/);
  assert.match(stream, /1250.55/);
  assert.match(stream, /text-delta/);
  assert(!stream.includes(token));
  assert(!stream.includes("llm-secret-never-prompt"));
  await runtime.memory.settled();
  const history = (await (
    await handler(request(`/threads/${threadId}`))
  ).json()) as any;
  assert(history.messages.some((message: any) => message.role === "assistant"));
  const serialized = JSON.stringify(model.doStreamCalls);
  assert(!serialized.includes("FORGED_SYSTEM_DO_NOT_TRUST"));
  assert(!serialized.includes(token));
  assert(!serialized.includes("llm-secret-never-prompt"));
  assert(model.doStreamCalls.length >= 2);
  assert(!JSON.stringify(history).includes(token));
});

test("input limits and client tool output injection never reach the model", async (t) => {
  const { handler, model } = await fixture(t);
  const { threadId } = (await (
    await handler(request("/threads", "POST", {}))
  ).json()) as any;
  for (const parts of [
    [{ type: "text", text: "x".repeat(2001) }],
    [{ type: "tool-fake", output: "fake" }],
  ]) {
    assert.equal(
      (
        await handler(
          request("/chat", "POST", {
            threadId,
            messages: [{ role: "user", parts }],
          }),
        )
      ).status,
      400,
    );
  }
  assert.equal(model.doStreamCalls.length, 0);
});
test("date and timezone are server-injected per request", () => {
  assert.match(
    instructions(new Date("2026-09-30T18:00:00Z"), "Asia/Jakarta"),
    /2026-10-01/,
  );
});
