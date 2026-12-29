import { D1Store } from "@mastra/cloudflare-d1";
import { createAgentHandler } from "./handler.js";
import { modelConfig } from "./config.js";
import { createRuntime } from "./runtime.js";
import type { FinanceRuntime } from "./runtime.js";
import { d1RateLimiter } from "./security.js";
import type { AgentEnv } from "./security.js";

let current:
  | {
      db: D1Database;
      model: string;
      base: string;
      key: string;
      runtime: FinanceRuntime;
    }
  | undefined;
export default {
  fetch(request: Request, env: AgentEnv & { DB: D1Database }) {
    return createAgentHandler(env, {
      runtime: async () => {
        const config = modelConfig(env);
        if (!config.apiKey || !config.model || !config.baseURL)
          throw new Error("Model not configured");
        if (
          !current ||
          current.db !== env.DB ||
          current.model !== config.model ||
          current.base !== config.baseURL ||
          current.key !== config.apiKey
        ) {
          const storage = new D1Store({
            id: "finance-memory",
            binding: env.DB,
            tablePrefix: "finance_",
          });
          current = {
            db: env.DB,
            model: config.model,
            base: config.baseURL,
            key: config.apiKey,
            runtime: createRuntime(storage, config),
          };
        }
        return current.runtime;
      },
      rateLimit: d1RateLimiter(env.DB),
    })(request);
  },
};
