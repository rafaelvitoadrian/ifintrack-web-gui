import { AgentError } from "./errors.js";

export type AgentEnv = Record<string, any>;
export function allowedTarget(raw: string | null, env: AgentEnv): string {
  const normalize = (value: string) => {
    const url = new URL(
      /^https?:\/\//i.test(value) ? value : `http://${value}`,
    );
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/"
    )
      throw new Error("Invalid backend");
    return url.origin;
  };
  try {
    const allow = String(env.AGENT_ALLOWED_BACKENDS || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean)
      .map(normalize);
    const target = normalize(raw || "");
    if (!allow.includes(target)) throw new Error("Not allowed");
    return target;
  } catch {
    throw new AgentError(
      403,
      "BACKEND_FORBIDDEN",
      "Server keuangan belum diizinkan oleh pengelola asisten.",
    );
  }
}

export function checkOrigin(request: Request, env: AgentEnv) {
  const origin = request.headers.get("Origin");
  const allowed = [
    new URL(request.url).origin,
    ...String(env.AGENT_ALLOWED_ORIGINS || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  ];
  if (origin && !allowed.includes(origin))
    throw new AgentError(403, "ORIGIN_FORBIDDEN", "Origin tidak diizinkan.");
}

export async function boundedJson(request: Request, limit = 32_768) {
  const reader = request.body?.getReader();
  if (!reader)
    throw new AgentError(400, "INVALID_INPUT", "Isi permintaan kosong.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new AgentError(
          413,
          "INPUT_TOO_LARGE",
          "Pesan terlalu panjang. Maksimum payload 32 KB.",
        );
      }
      chunks.push(part.value);
    }
    const all = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      all.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(all));
  } catch (error) {
    if (error instanceof AgentError) throw error;
    throw new AgentError(
      400,
      "INVALID_INPUT",
      "Permintaan bukan JSON yang valid.",
    );
  } finally {
    reader.releaseLock();
  }
}

export function localRateLimiter(limit = 20) {
  const buckets = new Map<string, { window: number; count: number }>();
  return async (resource: string) => {
    const window = Math.floor(Date.now() / 60_000);
    for (const [key, entry] of buckets)
      if (entry.window !== window) buckets.delete(key);
    const bucket = buckets.get(resource) || { window, count: 0 };
    if (++bucket.count > limit)
      throw new AgentError(
        429,
        "RATE_LIMIT",
        "Terlalu banyak permintaan. Coba lagi satu menit kemudian.",
      );
    buckets.set(resource, bucket);
  };
}

export function d1RateLimiter(db: D1Database, limit = 20) {
  return async (resource: string) => {
    const window = Math.floor(Date.now() / 60_000);
    const row = await db
      .prepare(
        `INSERT INTO agent_rate_limits(resource, window, requests) VALUES (?, ?, 1)
      ON CONFLICT(resource, window) DO UPDATE SET requests = requests + 1 WHERE requests < ? RETURNING requests`,
      )
      .bind(resource, window, limit)
      .first();
    if (!row)
      throw new AgentError(
        429,
        "RATE_LIMIT",
        "Terlalu banyak permintaan. Coba lagi satu menit kemudian.",
      );
    await db
      .prepare("DELETE FROM agent_rate_limits WHERE window < ?")
      .bind(window - 60)
      .run();
  };
}
