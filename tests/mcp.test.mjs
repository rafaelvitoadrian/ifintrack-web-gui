import test from "node:test";
import assert from "node:assert/strict";
import mcp from "../server/mcp.js";
import ai from "../server/ai.js";
import http from "node:http";
import { handleRequest } from "../cloudflare/worker.js";

function fixture() {
  const state = {
    accounts: [
      {
        id: 1,
        name: "Kas",
        accountNumber: "AKN001",
        description: "Harian",
        identRevision: 10,
        identActivationType: 1,
      },
    ],
    cats: [{ id: 11, category_name: "Makan", category_type: 2 }],
    transaction: {
      id: 100,
      name: "Makan siang",
      description: "Lama",
      nominal: 25000,
      jenis: 2,
      transactionDate: "2026-10-18T12:00:00",
      idAkunKeuangan: 1,
      category: { id: 11 },
      externalreference: "KEEP",
      internalreference: "KEEP-INT",
    },
    writes: [],
    failWrite: false,
  };
  const original = globalThis.fetch;
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://backend.example");
    assert.equal(options.headers.Authorization, "Bearer test-token");
    if (options.method && options.method !== "GET") {
      state.writes.push({
        method: options.method,
        path: url.pathname,
        body: JSON.parse(options.body),
      });
      if (state.failWrite) throw new Error("connection lost after sending");
      return Response.json({ id: 123 }, { status: 201 });
    }
    if (url.pathname === "/base/api/v1/akunkeuangan")
      return Response.json({ data: state.accounts });
    if (url.pathname === "/base/api/v1/akunkeuangan/1")
      return Response.json(state.accounts[0]);
    if (url.pathname.endsWith("/category/lists"))
      return Response.json({ data: state.cats });
    if (url.pathname.endsWith("/transaksikeuangan/detail"))
      return Response.json({ data: state.transaction });
    if (url.pathname.endsWith("/transaksikeuangan/lists"))
      return Response.json({ data: state.transactions || [state.transaction] });
    throw new Error("Unexpected backend read " + url.href);
  };
  let sequence = 0;
  const rpc = async (method, params, extra = {}) => {
    const response = await mcp.handleHttp({
      method: "POST",
      origin: "https://ui.example",
      headers: new Headers({
        Origin: "https://ui.example",
        Authorization: "Bearer test-token",
        "x-akun-target": "https://backend.example/base",
        "MCP-Protocol-Version": mcp.VERSION,
        ...extra,
      }),
      body: JSON.stringify({ jsonrpc: "2.0", id: ++sequence, method, params }),
    });
    return response;
  };
  const prepare = async (tool, args) => {
    const response = await rpc("tools/call", {
      name: "prepare_action",
      arguments: { tool, arguments: args },
    });
    assert.equal(
      response.body.result.isError,
      undefined,
      JSON.stringify(response.body),
    );
    return response.body.result.structuredContent;
  };
  const execute = (preview, requestId = crypto.randomUUID()) =>
    rpc("tools/call", {
      name: preview.tool,
      arguments: preview.arguments,
      _meta: {
        approval: {
          fingerprint: preview.fingerprint,
          expiresAt: preview.expiresAt,
          requestId,
        },
      },
    });
  return {
    state,
    rpc,
    prepare,
    execute,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

test("MCP initialization, catalog and same-origin authentication", async () => {
  const f = fixture();
  try {
    const init = await f.rpc("initialize", { protocolVersion: mcp.VERSION });
    assert.equal(init.body.result.protocolVersion, mcp.VERSION);
    assert.equal(init.body.result.capabilities.tools.listChanged, false);
    const list = await f.rpc("tools/list");
    assert.equal(list.body.result.tools.length, 8);
    assert.equal(
      (await f.rpc("tools/list", {}, { Origin: "https://evil.example" }))
        .status,
      403,
    );
    assert.equal(
      (await f.rpc("tools/list", {}, { Authorization: "" })).status,
      401,
    );
    assert.equal(
      (await f.rpc("tools/list", {}, { "MCP-Protocol-Version": "invalid" }))
        .status,
      400,
    );
    assert.equal(f.state.writes.length, 0);
  } finally {
    f.restore();
  }
});

test("MCP create tools need approval and build correct backend payloads, including an empty-account session", async () => {
  const f = fixture();
  try {
    const denied = await f.rpc("tools/call", {
      name: "create_account",
      arguments: { name: "Baru", accountType: 1 },
    });
    assert.equal(denied.body.result.isError, true);
    assert.equal(f.state.writes.length, 0);
    f.state.accounts = [];
    const account = await f.prepare("create_account", {
      name: "Baru",
      accountType: 1,
    });
    assert.equal(f.state.writes.length, 0);
    assert.equal(
      (await f.execute(account)).body.result.structuredContent.ok,
      true,
    );
    assert.deepEqual(f.state.writes[0].body, {
      name: "Baru",
      description: "Akun keuangan dibuat melalui MCP",
      accountType: 1,
      lifecycleEntity: { activationType: { identActivationType: 1 } },
    });
    f.state.accounts = [{ id: 1, name: "Kas" }];
    const category = await f.prepare("create_category", {
      accountId: 1,
      name: "Transportasi",
      type: 2,
    });
    await f.execute(category);
    assert.deepEqual(f.state.writes[1].body, {
      category_name: "Transportasi",
      category_type: 2,
      akunKeuangan: { id: 1 },
    });
    const tx = await f.prepare("create_transaction", {
      accountId: 1,
      name: "Makan",
      amount: 12000,
      type: 2,
      date: "2026-10-18T12:00",
      categoryId: 11,
    });
    await f.execute(tx);
    assert.equal(f.state.writes[2].body.transactionDate, "2026-10-18T12:00:00");
    assert.equal(f.state.writes[2].body.nominal, 12000);
    assert.equal(f.state.writes[2].body.idAkunKeuangan, 1);
    assert.equal(f.state.writes[2].body.category.id, 11);
  } finally {
    f.restore();
  }
});

test("MCP edits preserve untouched fields and lifecycle while rejecting stale data", async () => {
  const f = fixture();
  try {
    const account = await f.prepare("update_account", {
      accountId: 1,
      description: "Baru",
    });
    await f.execute(account);
    assert.deepEqual(f.state.writes[0].body, {
      name: "Kas",
      description: "Baru",
      lifecycleEntity: {
        identEntity: 1,
        identRevision: 10,
        activationType: { identActivationType: 1 },
      },
    });
    const stale = await f.prepare("update_account", {
      accountId: 1,
      name: "Baru",
    });
    f.state.accounts[0].identRevision++;
    const result = await f.execute(stale);
    assert.equal(result.body.result.isError, true);
    assert.match(result.body.result.content[0].text, /Data berubah/);
    assert.equal(f.state.writes.length, 1);
    const category = await f.prepare("update_category", {
      accountId: 1,
      categoryId: 11,
      name: "Makanan",
    });
    await f.execute(category);
    assert.equal(f.state.writes[1].body.category_type, 2);
    const tx = await f.prepare("update_transaction", {
      accountId: 1,
      transactionId: 100,
      amount: 30000,
    });
    await f.execute(tx);
    const body = f.state.writes[2].body;
    assert.equal(body.name, "Makan siang");
    assert.equal(body.description, "Lama");
    assert.equal(body.nominal, 30000);
    assert.equal(body.externalreference, undefined);
    assert.equal(body.internalreference, undefined);
  } finally {
    f.restore();
  }
});

test("MCP ownership, category direction, invalid inputs and tampered approvals fail before writes", async () => {
  const f = fixture();
  try {
    for (const args of [
      { accountId: 2, name: "Tidak berhak", type: 2 },
      { accountId: 1, name: "", type: 2 },
      { accountId: 1, name: "A", type: 2, target: "https://other.example" },
    ]) {
      const result = await f.rpc("tools/call", {
        name: "prepare_action",
        arguments: { tool: "create_category", arguments: args },
      });
      assert.equal(result.body.result.isError, true);
    }
    const args = {
      accountId: 1,
      name: "Makan",
      amount: 12000,
      type: 1,
      date: "2026-10-18T12:00",
      categoryId: 11,
    };
    const wrongType = await f.rpc("tools/call", {
      name: "prepare_action",
      arguments: { tool: "create_transaction", arguments: args },
    });
    assert.equal(wrongType.body.result.isError, true);
    assert.throws(
      () =>
        mcp.validate("create_transaction", {
          ...args,
          date: "2026-02-30T12:00",
        }),
      /Tanggal/,
    );
    assert.throws(
      () => mcp.validate("create_transaction", { ...args, amount: "12000" }),
      /tidak valid/,
    );
    const preview = await f.prepare("create_category", {
      accountId: 1,
      name: "A",
      type: 2,
    });
    preview.arguments.name = "B";
    assert.equal((await f.execute(preview)).body.result.isError, true);
    f.state.transaction.idAkunKeuangan = 2;
    const foreignTx = await f.rpc("tools/call", {
      name: "prepare_action",
      arguments: {
        tool: "update_transaction",
        arguments: { accountId: 1, transactionId: 100, name: "Changed" },
      },
    });
    assert.equal(foreignTx.body.result.isError, true);
    assert.equal(f.state.writes.length, 0);
  } finally {
    f.restore();
  }
});

test("MCP resolves edits by exact transaction name and date, rejecting ambiguous names", async () => {
  const f = fixture();
  try {
    f.state.transactions = [
      f.state.transaction,
      {
        ...f.state.transaction,
        id: 101,
        transactionDate: "2026-10-17T12:00:00",
      },
    ];
    const ambiguous = await f.rpc("tools/call", {
      name: "prepare_action",
      arguments: {
        tool: "update_transaction",
        arguments: { accountId: 1, matchName: "Makan siang", amount: 35000 },
      },
    });
    assert.equal(ambiguous.body.result.isError, true);
    const preview = await f.prepare("update_transaction", {
      accountId: 1,
      matchName: "Makan siang",
      matchDate: "2026-10-18",
      amount: 35000,
    });
    assert.equal(preview.arguments.transactionId, 100);
    assert.equal(
      (await f.execute(preview)).body.result.structuredContent.ok,
      true,
    );
    assert.equal(f.state.writes[0].body.id, 100);
  } finally {
    f.restore();
  }
});

test("MCP deduplicates concurrent writes and does not retry a lost write response", async () => {
  const f = fixture();
  try {
    const preview = await f.prepare("create_category", {
      accountId: 1,
      name: "A",
      type: 2,
    });
    const id = crypto.randomUUID();
    const results = await Promise.all([
      f.execute(preview, id),
      f.execute(preview, id),
    ]);
    assert.equal(f.state.writes.length, 1);
    assert.equal(results[0].body.result.structuredContent.ok, true);
    f.state.failWrite = true;
    const next = await f.prepare("create_category", {
      accountId: 1,
      name: "B",
      type: 2,
    });
    const nextId = crypto.randomUUID();
    await f.execute(next, nextId);
    await f.execute(next, nextId);
    assert.equal(f.state.writes.length, 2);
  } finally {
    f.restore();
  }
});

test("AI tool plans reject unsupported actions and require complete fields", () => {
  assert.deepEqual(
    ai.parseToolPlan('{"answer":"Halo","actions":[]}').actions,
    [],
  );
  assert.throws(
    () =>
      ai.parseToolPlan(
        '{"answer":"Hapus","actions":[{"tool":"delete_account","arguments":{}}]}',
      ),
    /tidak tersedia/,
  );
  assert.throws(
    () =>
      ai.parseToolPlan(
        '{"answer":"Buat","actions":[{"tool":"create_transaction","arguments":{"accountId":1}}]}',
      ),
    /wajib/,
  );
  assert.throws(() => ai.parseToolPlan("Berhasil dibuat"), /JSON/);
});

test("Cloudflare serves the same MCP protocol without forwarding it to backend or assets", async () => {
  const response = await handleRequest(
    new Request("https://ui.example/__akun/ai/mcp", {
      method: "POST",
      headers: {
        Origin: "https://ui.example",
        Authorization: "Bearer token",
        "x-akun-target": "https://backend.example",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: mcp.VERSION },
      }),
    }),
    { AKUN_AI_ENABLED: "true" },
    () => {
      throw new Error("Unexpected assets");
    },
  );
  assert.equal(response.status, 200);
  assert.equal(
    (await response.json()).result.serverInfo.name,
    "akunkeuangan-tools",
  );
});

test("AI proposes an initial account via MCP schema without writing and reserves content parts for text", async () => {
  const original = globalThis.fetch;
  let providerBody;
  globalThis.fetch = async (input, options = {}) => {
    if (String(input).startsWith("https://ai.example")) {
      providerBody = JSON.parse(options.body);
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                answer: "Saya siapkan akun baru untuk disetujui.",
                actions: [
                  {
                    tool: "create_account",
                    arguments: { name: "Kas", accountType: 1 },
                  },
                ],
              }),
            },
          },
        ],
      });
    }
    assert.ok(!options.method || options.method === "GET");
    return Response.json({ data: [] });
  };
  const env = {
    AKUN_AI_ENABLED: "true",
    AKUN_AI_PROVIDER: "custom",
    AKUN_AI_CUSTOM_BASE__URL: "https://ai.example/v1",
    AKUN_AI_CUSTOM_API__KEY: "secret",
    AKUN_AI_CUSTOM_MODEL: "test",
    AKUN_AI_RETRY__COUNT: "0",
  };
  const body = {
    target: "https://backend.example",
    token: "user-token",
    toolMode: true,
    question: "Buat akun Kas",
    content: [{ type: "text", text: "Buat akun Kas" }],
    prepared: [],
  };
  try {
    const response = await handleRequest(
      new Request("https://ui.example/__akun/ai/chat", {
        method: "POST",
        body: JSON.stringify(body),
      }),
      env,
      () => {
        throw new Error("assets");
      },
    );
    const data = await response.json();
    assert.equal(response.status, 200, JSON.stringify(data));
    assert.equal(data.actions[0].tool, "create_account");
    assert.equal(data.stats.total, 0);
    assert.match(providerBody.messages[0].content, /create_transaction/);
    assert.doesNotMatch(JSON.stringify(providerBody), /user-token/);
    const image = await handleRequest(
      new Request("https://ui.example/__akun/ai/chat", {
        method: "POST",
        body: JSON.stringify({
          ...body,
          content: [{ type: "image", data: "not-supported" }],
        }),
      }),
      env,
      () => {
        throw new Error("assets");
      },
    );
    assert.equal(image.status, 400);
    assert.match((await image.json()).error, /PNG|gambar/i);
  } finally {
    globalThis.fetch = original;
  }
});

test("Node HTTP adapter negotiates MCP and accepts initialized notifications", async () => {
  const server = http.createServer((req, res) =>
    mcp.handleNode(req, res, { enabled: true }),
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const headers = {
    Origin: origin,
    Authorization: "Bearer token",
    "x-akun-target": "https://backend.example",
    "Content-Type": "application/json",
  };
  try {
    const init = await fetch(origin, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: mcp.VERSION },
      }),
    });
    assert.equal((await init.json()).result.protocolVersion, mcp.VERSION);
    const notification = await fetch(origin, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "notifications/initialized",
      }),
    });
    assert.equal(notification.status, 202);
    assert.equal(await notification.text(), "");
    assert.equal((await fetch(origin, { headers })).status, 405);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("action planning fetches only owned metadata, not historical transactions", async () => {
  const original = globalThis.fetch;
  const reads = [];
  globalThis.fetch = async (input, options = {}) => {
    if (String(input).startsWith("https://ai.example"))
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                answer: "Saya siapkan kategori.",
                actions: [
                  {
                    tool: "create_category",
                    arguments: { accountId: 1, name: "Makan", type: 2 },
                  },
                ],
              }),
            },
          },
        ],
      });
    reads.push(String(input));
    assert.equal(options.method, "GET");
    if (String(input).endsWith("/akunkeuangan"))
      return Response.json({ data: [{ id: 1, name: "Kas" }] });
    if (String(input).includes("/category/lists"))
      return Response.json({ data: [] });
    throw new Error("Historical transaction read was not expected");
  };
  try {
    const response = await handleRequest(
      new Request("https://ui.example/__akun/ai/chat", {
        method: "POST",
        body: JSON.stringify({
          target: "https://backend.example",
          token: "token",
          toolMode: true,
          toolContextOnly: true,
          question: "Buat kategori Makan pada Kas",
          prepared: [],
        }),
      }),
      {
        AKUN_AI_ENABLED: "true",
        AKUN_AI_PROVIDER: "custom",
        AKUN_AI_CUSTOM_BASE__URL: "https://ai.example/v1",
        AKUN_AI_CUSTOM_API__KEY: "secret",
        AKUN_AI_CUSTOM_MODEL: "test",
        AKUN_AI_RETRY__COUNT: "0",
      },
      () => {
        throw new Error("assets");
      },
    );
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    assert.equal(result.stats.contextOnly, true);
    assert.equal(reads.length, 2);
  } finally {
    globalThis.fetch = original;
  }
});
