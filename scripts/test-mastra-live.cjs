// Opt-in, read-only Financial Tracker verification. Creates only an AI thread,
// not Financial Tracker users/accounts/transactions. Never print credentials.
const assert = require("node:assert/strict");
const { ngrokHeaders } = require("../server/backend-headers.js");
async function main() {
  const backend = process.env.AGENT_TEST_BACKEND || "http://127.0.0.1:9090";
  const endpoint = process.env.AGENT_TEST_URL || "http://127.0.0.1:4111";
  const username = process.env.AGENT_TEST_USER,
    password = process.env.AGENT_TEST_PASSWORD;
  assert(
    username && password,
    "Set AGENT_TEST_USER and AGENT_TEST_PASSWORD explicitly.",
  );
  const login = await fetch(backend + "/api/v1/user/loginv2", {
    method: "POST",
    headers: ngrokHeaders(backend),
    body: new URLSearchParams({ email: username, password }),
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(login.status, 200, "Backend login must succeed");
  const { token } = await login.json();
  assert(token, "Backend must return a token");
  const headers = {
    Authorization: `Bearer ${token}`,
    "x-akun-target": backend,
    "Content-Type": "application/json",
    ...ngrokHeaders(backend),
  };
  const path = (value) => endpoint + "/__akun/agent" + value;
  const unauthorized = await fetch(path("/threads"));
  assert.equal(unauthorized.status, 401);
  const invalid = await fetch(path("/threads"), {
    headers: { ...headers, Authorization: "Bearer invalid-test-token" },
  });
  assert.equal(invalid.status, 401);
  const created = await fetch(path("/threads"), {
    method: "POST",
    headers,
    body: "{}",
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(created.status, 201, "Agent must create an owned thread");
  const { threadId } = await created.json();
  if (process.argv.includes("--auth-only")) {
    const restored = await fetch(path(`/threads/${threadId}`), { headers });
    assert.equal(restored.status, 200);
    console.log(
      JSON.stringify({
        backendLogin: true,
        missingToken: unauthorized.status,
        invalidToken: invalid.status,
        ownedThread: true,
        llmCalls: 0,
        financialTrackerWrites: 0,
      }),
    );
    return;
  }
  let text =
    process.env.AGENT_TEST_QUESTION ||
    "Halo. Jelaskan singkat kemampuan baca saja Anda. Tidak perlu membaca transaksi atau menyebut jumlah rekening.";
  if (process.env.AGENT_TEST_SUMMARY === "true") {
    const owned = await fetch(backend + "/api/v1/akunkeuangan", {
      headers,
      signal: AbortSignal.timeout(30000),
    });
    assert.equal(owned.status, 200);
    const raw = await owned.json(); const accounts = (Array.isArray(raw) ? raw : raw.data).map(row => ({...row,id:row.id ?? row.ident ?? row.lifecycleEntity?.identEntity}));
    const account = accounts
      .slice()
      .sort((a, b) => Number(b.id) - Number(a.id))[0];
    assert(account, "Live summary needs at least one owned account");
    text = `Gunakan get_spending_summary untuk total pengeluaran rekening ID ${Number(account.id)} pada 1–30 September 2026. Lalu gunakan list_transactions untuk maksimal tiga transaksi pada rekening dan periode yang sama. Jika kosong jelaskan bahwa tidak ada data, jangan mengarang.`;
  }
  const response = await fetch(path("/chat"), {
    method: "POST",
    headers,
    body: JSON.stringify({
      threadId,
      messages: [{ role: "user", parts: [{ type: "text", text }] }],
    }),
    signal: AbortSignal.timeout(130000),
  });
  assert.equal(response.status, 200, "Agent must return an AI SDK stream");
  const output = await response.text();
  console.log(JSON.stringify({toolEvents:(output.match(/tool-output-available/g)||[]).length, errors:output.split("\n").filter(line=>line.includes('"type":"error"')).map(line=>line.slice(0,700))})); assert(output.includes("text-delta"), "Provider must stream text");
  assert(
    !output.includes('"type":"error"'),
    "Stream must not contain an agent error",
  );
  assert(!output.includes(token), "Token must never appear in stream");
  if (process.env.AGENT_TEST_SUMMARY === "true")
    assert(
      output.includes("tool-output-available"),
      "Real summary tool must return data",
    );
  const history = await fetch(path(`/threads/${threadId}`), { headers });
  assert.equal(history.status, 200);
  const stored = await history.json();
  assert(
    stored.messages.some((message) => message.role === "assistant"),
    "Assistant response must persist",
  );
  assert(
    !JSON.stringify(stored).includes(token),
    "Token must never appear in history",
  );
  console.log(
    JSON.stringify({
      backendLogin: true,
      missingToken: unauthorized.status,
      invalidToken: invalid.status,
      streaming: true,
      persistedMessages: stored.messages.length,
      toolCalls: (output.match(/tool-input-available/g) || []).length,
      financialTrackerWrites: 0,
    }),
  );
}
main().catch((error) => {
  console.error("Live finance-agent check failed:", error.message);
  process.exitCode = 1;
});

