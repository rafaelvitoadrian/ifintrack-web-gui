// Studio is local-only. Real token-bound runs are tested through the application
// endpoint; the Studio must never supply unverified user credentials to tools.
import { mkdirSync } from "node:fs";
import { LibSQLStore } from "@mastra/libsql";
import { createRuntime } from "../runtime.js";
import { modelConfig } from "../config.js";
import path from "node:path";
process.env.MASTRA_TELEMETRY_DISABLED = "true";
const root = process.env.AGENT_PROJECT_ROOT || process.cwd();
mkdirSync(path.join(root, "data"), { recursive: true });
export const { mastra } = createRuntime(
  new LibSQLStore({
    id: "studio-finance",
    url:
      process.env.AGENT_SQLITE_URL ||
      `file:${path.join(root, "data/agent.db").replaceAll("\\", "/")}`,
  }),
  modelConfig(process.env, path.join(root, "../etc/ai.env")),
  undefined,
  { host: "127.0.0.1", port: Number(process.env.AGENT_STUDIO_PORT || 4113) },
);
