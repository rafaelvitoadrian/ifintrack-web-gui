import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import type { AgentEnv } from "./security.js";

const defaultPath = "/chat/completions";

/** Model settings: `ai.*` names in the optional file, overridden by `ai.*` or
 * `AKUN_AI_*` variables (`AKUN_AI_CUSTOM_BASE__URL` is `ai.custom.base-url`). */
export function modelConfig(env: AgentEnv, envFile?: string) {
  const values: Record<string, unknown> =
    envFile && existsSync(envFile)
      ? { ...parseEnv(readFileSync(envFile, "utf8")) }
      : {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined || value === "") continue;
    if (key.startsWith("ai.")) values[key] = value;
    if (key.startsWith("AKUN_AI_"))
      values[
        `ai.${key.slice(8).toLowerCase().replaceAll("__", "-").replaceAll("_", ".")}`
      ] = value;
  }
  const text = (key: string) => String(values[key] ?? "").trim();
  const name =
    text("ai.provider").toLowerCase() === "custom" ? "custom" : "ninerouter";
  return {
    baseURL: text(`ai.${name}.base-url`).replace(/\/+$/, ""),
    apiKey: text(`ai.${name}.api-key`),
    model: text(`ai.${name}.model`).split(",")[0].trim(),
    path: text(`ai.${name}.path`) || defaultPath,
  };
}
