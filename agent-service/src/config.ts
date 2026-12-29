import legacyGateway from "../../server/ai.js";
import type { AgentEnv } from "./security.js";

export function modelConfig(env: AgentEnv, envFile = "/nonexistent/ai.env") {
  const values: Record<string, any> = {};
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith("ai.")) values[key] = value;
    if (key.startsWith("AKUN_AI_"))
      values[
        `ai.${key.slice(8).toLowerCase().replaceAll("__", "-").replaceAll("_", ".")}`
      ] = value;
  }
  const cfg = legacyGateway.buildAiConfig({
    envFile,
    env: values,
    log: () => {},
  });
  const provider = cfg.provider === "custom" ? cfg.custom : cfg.ninerouter;
  return {
    baseURL: provider.baseUrl,
    apiKey: provider.apiKey,
    model:
      cfg.provider === "custom" ? cfg.custom.model : cfg.ninerouter.models[0],
    path: provider.path,
  };
}
