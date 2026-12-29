import test from "node:test";
import assert from "node:assert/strict";
import { diagnose, agentEvent } from "../src/diagnostics.js";
import { AgentError } from "../src/errors.js";
import { createAgentHandler } from "../src/handler.js";

test("diagnostic logs retain phase/status without serializing secrets or error bodies", () => {
  const output: string[] = [];
  const original = console.log;
  console.log = value => output.push(String(value));
  try {
    const failure = Object.assign(new Error("private-token private-prompt private-url"), { cause: { statusCode: 402, responseBody: "private-secret" } });
    agentEvent(true, "fixture-trace", "stream.failed", "provider-or-tool", failure);
    assert.equal(diagnose(failure).code, "PROVIDER_QUOTA_OR_RATE_LIMIT");
    assert.equal(JSON.parse(output[0]).upstreamStatus, 402);
    assert.ok(!output.join().includes("private-"));
    assert.equal(diagnose(Object.assign(new Error("model is not allowed for this API key"), { statusCode: 404 })).code, "PROVIDER_MODEL_NOT_ALLOWED");
    agentEvent(false, "fixture-trace", "ignored", "origin");
    assert.equal(output.length, 1);
  } finally { console.log = original; }
});

test("backend allowlist failure exposes a safe trace ID before opening storage", async () => {
  const handler = createAgentHandler({ AGENT_ENABLED: "true", AGENT_ALLOWED_BACKENDS: "https://allowed.invalid" }, {
    runtime: async () => { throw new Error("storage must not open"); },
    rateLimit: async () => {},
  });
  const response = await handler(new Request("https://ui.invalid/__akun/agent/threads", { headers: { Authorization: "Bearer fixture-secret", "x-akun-target": "http://192.168.100.210:9090" } }));
  const body = await response.json() as any;
  assert.equal(response.status, 403);
  assert.equal(body.code, "BACKEND_FORBIDDEN");
  assert.match(body.traceId, /^[a-f0-9-]{36}$/);
  assert.equal(response.headers.get("X-Agent-Trace-Id"), body.traceId);
  assert.ok(!JSON.stringify(body).includes("fixture-secret"));
  assert.equal(diagnose(new AgentError(422, "DATA_LIMIT", "Pilih rekening lain")).code, "DATA_LIMIT");
});
