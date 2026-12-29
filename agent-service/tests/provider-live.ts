// Opt-in real provider smoke test. ONLY fictional fixture financial data leaves
// this process. No Financial Tracker request is made by this test.
import assert from "node:assert/strict";
import { LibSQLStore } from "@mastra/libsql";
import { createRuntime } from "../src/runtime.js";
import { createAgentHandler } from "../src/handler.js";
import { modelConfig } from "../src/config.js";
import { localRateLimiter } from "../src/security.js";
import { handleChatStream } from "@mastra/ai-sdk";
process.env.MASTRA_TELEMETRY_DISABLED = "true";
assert.equal(
  process.env.AGENT_TEST_FIXTURE_PROVIDER,
  "true",
  "Explicitly enable the fictional-fixture provider test",
);
// Resolve Windows drive paths without exposing the config contents.
const { fileURLToPath } = await import("node:url");
const config = modelConfig(
  process.env,
  fileURLToPath(new URL("../../etc/ai.env", import.meta.url)),
);
assert(
  config.apiKey && config.baseURL && config.model,
  "Existing ai.env must contain a configured provider",
);
const store = new LibSQLStore({
  id: "fictional-provider-smoke",
  url: ":memory:",
});
const runtime = createRuntime(store, config);
const handler = createAgentHandler(
  { AGENT_ENABLED: "true", AGENT_ALLOWED_BACKENDS: "https://fixture.invalid" },
  {
    runtime: async () => runtime,
    rateLimit: localRateLimiter(),
    stream: ((options: any) =>
      handleChatStream({
        ...options,
        onError: (error: any) => {
          const diagnostics = [];
          for (
            let cause = error, depth = 0;
            cause && depth < 4;
            cause = cause.cause, depth++
          )
            diagnostics.push({
              name: cause.name,
              status: cause.statusCode,
              message: String(cause.message || "")
                .replaceAll(config.apiKey, "[redacted]")
                .slice(0, 300),
            });
          console.error(
            "Fictional fixture provider diagnostics:",
            JSON.stringify(diagnostics),
          );
          return "Provider fixture test failed";
        },
      })) as typeof handleChatStream,
    verify: async (target) => ({
      target,
      token: "fictional-session",
      principal: "fictional-user",
      resource: "fictional-user",
    }),
    client: () => ({
      accounts: async () => [
        { id: 1, name: "Rekening FIKTIF untuk pengujian" },
      ],
      categories: async () => [
        { id: 10, category_name: "Makan FIKTIF", category_type: 2 },
      ],
      transactions: async () => [
        {
          id: 1,
          idAkunKeuangan: 1,
          nominal: "1250.1",
          jenis: 2,
          transactionDate: "2026-09-01T10:00:00",
          category: { id: 10 },
        },
        {
          id: 2,
          idAkunKeuangan: 1,
          nominal: "0.45",
          jenis: 2,
          transactionDate: "2026-09-02T10:00:00",
          category: { id: 10 },
        },
      ],
    }),
  },
);
const headers = {
  Authorization: "Bearer fictional-session",
  "x-akun-target": "https://fixture.invalid",
  "Content-Type": "application/json",
};
try {
  const created = await handler(
    new Request("http://fixture-ui/__akun/agent/threads", {
      method: "POST",
      headers,
      body: "{}",
    }),
  );
  assert.equal(created.status, 201);
  const { threadId } = (await created.json()) as any;
  const response = await handler(
    new Request("http://fixture-ui/__akun/agent/chat", {
      method: "POST",
      headers,
      body: JSON.stringify({
        threadId,
        messages: [
          {
            role: "user",
            parts: [
              {
                type: "text",
                text: "Gunakan get_spending_summary untuk menyebut total pengeluaran 1 sampai 30 September 2026. Ini seluruhnya data fiktif pengujian.",
              },
            ],
          },
        ],
      }),
    }),
  );
  assert.equal(response.status, 200);
  const output = await response.text();
  assert.match(
    output,
    /tool-output-available/,
    "Provider must support native tool calls",
  );
  assert.match(
    output,
    /1250.55/,
    "Exact fractional fixture sum must appear in tool output",
  );
  assert.match(output, /text-delta/, "Provider must stream answer text");
  assert(
    !output.includes('"type":"error"'),
    "Provider stream must not contain an error",
  );
  assert(!output.includes(config.apiKey));
  console.log(
    JSON.stringify({
      realProvider: true,
      nativeToolCalls: true,
      streaming: true,
      exactFixtureTotal: "1250.55",
      realFinancialDataRead: false,
    }),
  );
} finally {
  await runtime.memory.settled();
  await store.close();
}
