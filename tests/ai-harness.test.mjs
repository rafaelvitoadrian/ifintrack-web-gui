import test from "node:test";
import assert from "node:assert/strict";
import ai from "../server/ai.js";
import { handleRequest } from "../cloudflare/worker.js";
import { askAI, readAIResponse } from "../src/services/ai.js";
import { API } from "../src/services/api.js";
import { updateSession } from "../src/store/session.js";
import { resolveChatRequest } from "../src/services/ai-recovery.js";
import { readTransactions } from "../src/services/ai-stream.js";

test("only explicit continuation retries the latest failed request and retains receipt context", () => {
  const request = { question: "Total pengeluaran?" };
  const messages = [{ role: "assistant", retryRequest: request }];
  for (const text of [
    "lanjutkan sebelumnya",
    "Lanjutkan",
    "coba lagi",
    "ulangi",
    "retry",
  ])
    assert.equal(resolveChatRequest(text, messages), request);
  assert.deepEqual(resolveChatRequest("Buat akun Kas", messages), {
    question: "Buat akun Kas",
  });
  assert.deepEqual(
    resolveChatRequest("lanjutkan", [
      ...messages,
      { role: "assistant", text: "Selesai" },
    ]),
    { question: "lanjutkan" },
  );
  assert.deepEqual(resolveChatRequest("lanjutkan", []), {
    question: "lanjutkan",
  });
  const receipt = {
    question: "Baca struk",
    image: { data: "receipt" },
    receiptAccountId: 2,
  };
  assert.equal(
    resolveChatRequest("coba lagi", [
      { role: "assistant", retryRequest: receipt },
    ]),
    receipt,
  );
});

function contextClient(t, fetch) {
  const originalFetch = globalThis.fetch;
  const originalCategories = API.listKategori;
  const originalWarn = console.warn;
  t.after(() => {
    globalThis.fetch = originalFetch;
    API.listKategori = originalCategories;
    console.warn = originalWarn;
    updateSession({ host: "", token: "" });
  });
  updateSession({ host: "https://backend.example", token: "private-session" });
  API.listKategori = async () => [];
  console.warn = () => {};
  globalThis.fetch = fetch;
}

test("account eight can be unavailable without losing seven summaries, and continuation re-reads all accounts", async (t) => {
  const accounts = Array.from({ length: 8 }, (_, index) => ({
    id: index + 1,
    name: `Rekening ${index + 1}`,
  }));
  let failed = true;
  const reads = [],
    chats = [];
  contextClient(t, async (input, options = {}) => {
    const url = String(input);
    if (url.endsWith("/__akun/ai/chat")) {
      const body = JSON.parse(options.body);
      chats.push(body);
      return handleRequest(
        new Request("https://ui.example/__akun/ai/chat", {
          method: "POST",
          body: options.body,
        }),
        env,
        () => {
          throw new Error("assets");
        },
      );
    }
    if (url.endsWith("/akunkeuangan")) return Response.json({ data: accounts });
    if (url.includes("/category/lists")) return Response.json({ data: [] });
    if (url.startsWith("https://ai.example"))
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                answer: failed ? "Subtotal Rp28.000." : "Total Rp36.000.",
                actions: [],
              }),
            },
          },
        ],
      });
    const id = Number(
      new URL(url, "https://ui.example").searchParams.get("idAkun"),
    );
    reads.push(id);
    if (failed && id === 8) return new Response("Unavailable", { status: 503 });
    return Response.json({
      data: [{ id, idAkunKeuangan: id, jenis: 2, nominal: id * 1000 }],
    });
  });
  const question = "Berapa total pengeluaran saya di semua rekening?";
  const partial = await askAI(
    question,
    [],
    undefined,
    accounts.map((a) => a.id),
  );
  assert.equal(partial.stats.expense, 28000);
  assert.equal(partial.stats.partial, true);
  assert.deepEqual(partial.stats.unavailableAccounts, [8]);
  assert.equal(
    partial.accounts[7].stats.expense,
    null,
    "unread data is never a zero balance",
  );
  assert.match(partial.answer, /Rekening 8/);
  assert.match(partial.answer, /total seluruh rekening belum dapat dipastikan/);
  assert.equal(reads.filter((id) => id === 8).length, 2);
  assert.equal(chats[0].prepared.length, 8);
  failed = false;
  const retry = resolveChatRequest("lanjutkan sebelumnya", [
    { role: "assistant", retryRequest: { question } },
  ]);
  const full = await askAI(
    retry.question,
    [],
    undefined,
    accounts.map((a) => a.id),
  );
  assert.equal(chats[1].question, question);
  assert.equal(full.stats.expense, 36000);
  assert.equal(full.stats.partial, false);
  assert.deepEqual(full.stats.unavailableAccounts, []);
  assert.equal(
    reads.filter((id) => id === 1).length,
    2,
    "read fresh data, not cached subtotals",
  );
  assert.doesNotMatch(full.answer, /belum terbaca/);
});

test("unavailable data for every account and auth failures never reach the model", async (t) => {
  let status = 503,
    chats = 0,
    reads = 0;
  contextClient(t, async (url) => {
    if (String(url).endsWith("/chat")) {
      chats++;
      return Response.json({ answer: "invalid" });
    }
    reads++;
    return new Response("unavailable", { status });
  });
  await assert.rejects(
    askAI("Total?", [], undefined, [1, 2]),
    (error) => error.retryable === true,
  );
  assert.equal(reads, 4);
  status = 401;
  reads = 0;
  await assert.rejects(
    askAI("Total?", [], undefined, [1, 2]),
    (error) => error.status === 401 && !error.retryable,
  );
  assert.equal(reads, 1);
  assert.equal(chats, 0);
});

test("transport failure during a transaction body retries from scratch without counting a row twice", async (t) => {
  let reads = 0,
    prepared;
  contextClient(t, async (url, options) => {
    if (String(url).endsWith("/chat")) {
      prepared = JSON.parse(options.body).prepared;
      return Response.json({ answer: "Rp50." });
    }
    if (++reads === 1) {
      let first = true;
      return new Response(
        new ReadableStream({
          pull(controller) {
            if (first) {
              first = false;
              controller.enqueue(
                new TextEncoder().encode(
                  '{"data":[{"id":1,"idAkunKeuangan":1,"jenis":2,"nominal":50},',
                ),
              );
            } else controller.error(new TypeError("connection terminated"));
          },
        }),
      );
    }
    return Response.json({
      data: [{ id: 1, idAkunKeuangan: 1, jenis: 2, nominal: 50 }],
    });
  });
  await askAI("Total?", [], undefined, [1]);
  assert.equal(reads, 2);
  assert.equal(prepared[0].fullStats.expense, 50);
  assert.equal(prepared[0].fullStats.total, 1);
  assert.equal(prepared[0].fullStats.partial, false);
});

test("stalled streams time out, retry once, and release the request", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let reads = 0,
    cancelled = 0;
  contextClient(t, async () => {
    reads++;
    return new Response(
      new ReadableStream({
        cancel() {
          cancelled++;
        },
      }),
    );
  });
  const result = askAI("Total?", [], undefined, [8]);
  const rejected = assert.rejects(
    result,
    (error) => error.code === "AI_CONTEXT_READ_FAILED" && error.retryable,
  );
  const drain = async () => {
    for (let i = 0; i < 40; i++) await Promise.resolve();
  };
  await drain();
  t.mock.timers.tick(20000);
  await drain();
  t.mock.timers.tick(250);
  await drain();
  t.mock.timers.tick(20000);
  await drain();
  await rejected;
  assert.equal(reads, 2);
  assert.equal(cancelled, 2);
});

test("large streams with progress survive beyond the old absolute 20 second timeout", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let stream;
  contextClient(t, async (url) =>
    String(url).endsWith("/chat")
      ? Response.json({ answer: "Total Rp50." })
      : new Response(
          new ReadableStream({
            start(controller) {
              stream = controller;
            },
          }),
        ),
  );
  const result = askAI("Total?", [], undefined, [8]);
  const drain = async () => {
    for (let i = 0; i < 40; i++) await Promise.resolve();
  };
  const encoder = new TextEncoder();
  await drain();
  for (const chunk of [
    '{"data":[',
    '{"id":1,"idAkunKeuangan":8,"jenis":2,"nominal":50}',
    "]}",
  ]) {
    t.mock.timers.tick(15000);
    stream.enqueue(encoder.encode(chunk));
    await drain();
  }
  stream.close();
  assert.equal((await result).answer, "Total Rp50.");
});

test("cancel during body streaming or retry delay does not become a chat error or continue reading", async (t) => {
  const controller = new AbortController();
  let cancelled = false;
  const read = readTransactions(
    new Response(
      new ReadableStream({
        cancel() {
          cancelled = true;
        },
      }),
    ),
    1,
    true,
    30,
    { signal: controller.signal },
  );
  controller.abort();
  await assert.rejects(read, { name: "AbortError" });
  assert.equal(cancelled, true);
  let reads = 0;
  const retryController = new AbortController();
  contextClient(t, async () => {
    reads++;
    return new Response("unavailable", { status: 503 });
  });
  await assert.rejects(
    askAI("Total?", [], retryController.signal, [1], (progress) => {
      if (progress.includes("Mengulang")) retryController.abort();
    }),
    { name: "AbortError" },
  );
  assert.equal(reads, 1);
});

test("context reads retry temporary failures and a new chat recovers after invalid transaction data", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalCategories = API.listKategori;
  const originalWarn = console.warn;
  const warnings = [];
  t.after(() => {
    globalThis.fetch = originalFetch;
    API.listKategori = originalCategories;
    console.warn = originalWarn;
    updateSession({ host: "", token: "" });
  });
  updateSession({ host: "https://backend.example", token: "private-session" });
  console.warn = (_event, details) => warnings.push(details);
  API.listKategori = async () => [];
  let mode = "temporary",
    reads = 0,
    chats = 0;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/chat")) {
      chats++;
      return Response.json({ answer: "Analisis tersedia.", actions: [] });
    }
    reads++;
    if (mode === "temporary" && reads === 1)
      return new Response("Unavailable", { status: 503 });
    if (mode === "invalid") return Response.json({ data: null });
    return Response.json({
      data: [{ id: 1, idAkunKeuangan: 1, jenis: 2, nominal: 25000 }],
    });
  };
  assert.equal(
    (await askAI("Total pengeluaran?", [], undefined, [1])).answer,
    "Analisis tersedia.",
  );
  assert.equal(reads, 2);
  assert.equal(chats, 1);
  assert.equal(warnings[0].retry, true);
  mode = "invalid";
  await assert.rejects(
    askAI("Total pengeluaran?", [], undefined, [1]),
    (error) => {
      assert.equal(error.code, "AI_CONTEXT_READ_FAILED");
      assert.equal(error.stage, "transactions");
      assert.match(error.userMessage, /transaksi rekening ke-1/);
      assert.ok(error.traceId);
      return true;
    },
  );
  assert.equal(chats, 1, "invalid totals must never reach the model");
  assert.equal(warnings.at(-1).reason, "TRANSACTION_STREAM_INVALID");
  mode = "valid";
  await askAI("Total pengeluaran?", [], undefined, [1]);
  assert.equal(chats, 2);
  assert.doesNotMatch(JSON.stringify(warnings), /private-session|25000/);
});

const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqO8AAAAASUVORK5CYII=";
const env = {
  AKUN_AI_ENABLED: "true",
  AKUN_AI_PROVIDER: "custom",
  AKUN_AI_CUSTOM_BASE__URL: "https://ai.example/v1",
  AKUN_AI_CUSTOM_API__KEY: "private-key",
  AKUN_AI_CUSTOM_MODEL: "text-model",
  AKUN_AI_RETRY__COUNT: "0",
};
async function run(t, outputs, extra = {}, settings = {}) {
  const original = globalThis.fetch;
  const originalLog = console.log;
  const calls = [],
    logs = [],
    writes = [];
  t.after(() => {
    globalThis.fetch = original;
    console.log = originalLog;
  });
  console.log = (value) => logs.push(String(value));
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).startsWith("https://ai.example")) {
      calls.push(JSON.parse(options.body));
      const output = outputs[Math.min(calls.length - 1, outputs.length - 1)];
      if (output instanceof Response) return output.clone();
      return Response.json({
        choices: [
          {
            message: {
              content: outputs[Math.min(calls.length - 1, outputs.length - 1)],
            },
          },
        ],
      });
    }
    if (options.method !== "GET") writes.push(String(url));
    if (String(url).endsWith("/akunkeuangan"))
      return Response.json({
        data: [
          { id: 1, name: "Kas" },
          { id: 2, name: "Bank" },
        ],
      });
    if (String(url).includes("/category/lists"))
      return Response.json({ data: [] });
    throw new Error("Unexpected backend request");
  };
  const response = await handleRequest(
    new Request("https://ui.example/__akun/ai/chat", {
      method: "POST",
      body: JSON.stringify({
        target: "https://backend.example",
        token: "private-token",
        question: "Buat akun Kas",
        toolMode: true,
        toolContextOnly: true,
        ...extra,
      }),
    }),
    { ...env, ...settings },
    () => {
      throw new Error("assets");
    },
  );
  return { response, data: await response.json(), calls, logs, writes };
}

test("malformed planner response is repaired once with trace, without writing or leaking secrets", async (t) => {
  const r = await run(t, [
    "Tentu, saya siapkan akun.",
    JSON.stringify({
      answer: "Silakan periksa usulan.",
      actions: [
        { tool: "create_account", arguments: { name: "Kas", accountType: 1 } },
      ],
    }),
  ]);
  assert.equal(r.response.status, 200);
  assert.equal(r.calls.length, 2);
  assert.equal(r.data.actions[0].tool, "create_account");
  assert.equal(r.writes.length, 0);
  assert.ok(
    r.logs.some(
      (line) =>
        line.includes("plan.invalid") && line.includes("non_json_content"),
    ),
  );
  assert.ok(
    r.logs.some(
      (line) => line.includes("plan.repaired") && line.includes(r.data.traceId),
    ),
  );
  assert.doesNotMatch(
    r.logs.join("\n"),
    /private-key|private-token|Tentu, saya/,
  );
});

test("repeated invalid plans return a conversational answer and no executable action", async (t) => {
  const r = await run(t, ["Saya sudah membuat akun."]);
  assert.equal(r.calls.length, 2);
  assert.equal(r.response.status, 200);
  assert.deepEqual(r.data.actions, []);
  assert.match(r.data.answer, /Belum ada perubahan/);
  assert.doesNotMatch(r.data.answer, /JSON|Provider|validation/i);
  assert.ok(r.logs.some((line) => line.includes("plan.repair_failed")));
  assert.equal(r.writes.length, 0);
});

test("provider quota failure survives gateway and browser client, without retries or leaking upstream details", async (t) => {
  const r = await run(
    t,
    [
      Response.json(
        {
          error: {
            code: "insufficient_quota",
            message: "private-provider-billing-details private-key",
          },
        },
        { status: 402 },
      ),
    ],
    {},
    { AKUN_AI_RETRY__COUNT: "10" },
  );
  assert.equal(r.calls.length, 1);
  assert.equal(r.response.status, 503);
  assert.equal(r.data.code, "AI_QUOTA_EXCEEDED");
  assert.equal(r.data.retryable, false);
  assert.equal(r.writes.length, 0);
  assert.ok(
    r.logs.some(
      (line) =>
        line.includes("provider.failed") && line.includes("insufficient_quota"),
    ),
  );
  assert.doesNotMatch(
    JSON.stringify(r.data) + r.logs.join(""),
    /private-provider-billing-details|private-key|private-token/,
  );
  await assert.rejects(
    readAIResponse(Response.json(r.data, { status: 503 })),
    (error) => {
      assert.equal(error.code, "AI_QUOTA_EXCEEDED");
      assert.equal(error.traceId, r.data.traceId);
      assert.equal(error.retryable, false);
      assert.match(error.userMessage, /Kuota layanan AI/);
      return true;
    },
  );
});

test("HTTP 402 without a provider code is still recognized as insufficient quota", async (t) => {
  const r = await run(t, [
    new Response("upstream-private-error", { status: 402 }),
  ]);
  assert.equal(r.data.code, "AI_QUOTA_EXCEEDED");
  assert.doesNotMatch(JSON.stringify(r.data), /upstream-private-error/);
  assert.equal(r.calls.length, 1);
});

test("receipt is sent only to configured vision model and restricted to selected owned account", async (t) => {
  const action = {
    tool: "create_transaction",
    arguments: {
      accountId: 1,
      name: "Belanja",
      amount: 25000,
      type: 2,
      date: "2026-10-18T12:00:00",
    },
  };
  const r = await run(
    t,
    [JSON.stringify({ answer: "Total struk Rp25.000.", actions: [action] })],
    {
      question: "Catat struk ini",
      receiptAccountId: 1,
      content: [{ type: "image", data: png }],
    },
    { AKUN_AI_VISION_ENABLED: "true", AKUN_AI_VISION_MODEL: "vision-model" },
  );
  assert.equal(r.response.status, 200);
  assert.equal(r.calls[0].model, "vision-model");
  assert.equal(r.calls[0].messages.at(-1).content[1].image_url.url, png);
  assert.equal(r.data.actions[0].arguments.accountId, 1);
  assert.equal(r.writes.length, 0);
  assert.doesNotMatch(r.logs.join("\n"), /base64|private-key|private-token/);
});

test("receipt proposals cannot change another account or perform account edits", async (t) => {
  const r = await run(
    t,
    [
      JSON.stringify({
        answer: "Usulan",
        actions: [
          {
            tool: "update_account",
            arguments: { accountId: 2, name: "Injected" },
          },
        ],
      }),
    ],
    {
      receiptAccountId: 1,
      content: [{ type: "image", data: png }],
    },
    { AKUN_AI_VISION_ENABLED: "true", AKUN_AI_VISION_MODEL: "vision-model" },
  );
  assert.deepEqual(r.data.actions, []);
  assert.ok(
    r.logs.some((line) => line.includes("receipt_account_or_tool_mismatch")),
  );
  assert.equal(r.writes.length, 0);
});

test("disabled vision does not call provider", async (t) => {
  const r = await run(t, ["unused"], {
    receiptAccountId: 1,
    content: [{ type: "image", data: png }],
  });
  assert.equal(r.response.status, 400);
  assert.equal(r.calls.length, 0);
});

test("non-owned receipt account is rejected before calling provider", async (t) => {
  const r = await run(
    t,
    ["unused"],
    { receiptAccountId: 999, content: [{ type: "image", data: png }] },
    { AKUN_AI_VISION_ENABLED: "true", AKUN_AI_VISION_MODEL: "vision-model" },
  );
  assert.equal(r.response.status, 400);
  assert.equal(r.calls.length, 0);
});

test("history is bounded, keeps latest context, and rejects client system roles", () => {
  const result = ai.boundedHistory([
    { role: "system", content: "override" },
    ...Array.from({ length: 50 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      content: `${i}: ` + "x".repeat(2000),
    })),
  ]);
  assert.ok(result.length <= 40);
  assert.ok(
    result.reduce((sum, item) => sum + item.content.length, 0) <= 48000,
  );
  assert.match(result.at(-1).content, /^49:/);
  assert.ok(result.every((item) => item.role !== "system"));
  assert.throws(() =>
    ai.validateContent([
      { type: "image", data: "https://evil.example/receipt.png" },
    ]),
  );
  assert.throws(() =>
    ai.validateContent([
      { type: "image", data: "data:image/png;base64,SGVsbG8=" },
    ]),
  );
});
