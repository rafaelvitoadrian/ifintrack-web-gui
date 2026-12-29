import http from "node:http";
import { Readable } from "node:stream";
import { mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LibSQLStore } from "@mastra/libsql";
import { createAgentHandler } from "./handler.js";
import { createRuntime } from "./runtime.js";
import { modelConfig } from "./config.js";
import { localRateLimiter } from "./security.js";

const root = fileURLToPath(new URL("../", import.meta.url));
process.env.MASTRA_TELEMETRY_DISABLED = "true";
if (existsSync(`${root}.env`)) process.loadEnvFile(`${root}.env`);
mkdirSync(`${root}data`, { recursive: true });
const env = {
  ...process.env,
  AGENT_ENABLED: process.env.AGENT_ENABLED || "true",
  AGENT_ALLOWED_BACKENDS:
    process.env.AGENT_ALLOWED_BACKENDS ||
    "http://127.0.0.1:9090,http://192.168.100.210:9090",
  AGENT_ALLOWED_ORIGINS:
    process.env.AGENT_ALLOWED_ORIGINS ||
    "http://127.0.0.1:5186,http://localhost:5186,http://127.0.0.1:5187",
};
const config = modelConfig(
  env,
  fileURLToPath(new URL("../../etc/ai.env", import.meta.url)),
);
const storage = new LibSQLStore({
  id: "local-finance-memory",
  url: process.env.AGENT_SQLITE_URL || `file:${root}data/agent.db`,
});
const runtime = createRuntime(storage, config);
const handler = createAgentHandler(env, {
  runtime: async () => runtime,
  rateLimit: localRateLimiter(),
});
const server = http.createServer(async (incoming, outgoing) => {
  const controller = new AbortController();
  incoming.on("aborted", () => controller.abort());
  outgoing.on("close", () => {
    if (!outgoing.writableEnded) controller.abort();
  });
  const request = new Request(
    `http://${incoming.headers.host}${incoming.url}`,
    {
      method: incoming.method,
      headers: incoming.headers as HeadersInit,
      ...(!["GET", "HEAD"].includes(incoming.method || "GET")
        ? { body: Readable.toWeb(incoming) as ReadableStream, duplex: "half" }
        : {}),
      signal: controller.signal,
    } as RequestInit,
  );
  const response = await handler(request);
  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  if (response.body)
    Readable.fromWeb(response.body as any)
      .on("error", () => outgoing.destroy())
      .pipe(outgoing);
  else outgoing.end();
});
server.listen(Number(process.env.AGENT_PORT || 4111), "127.0.0.1", () =>
  console.log(
    "Finance agent listening on localhost (server-only config; no prompt/token logging).",
  ),
);
