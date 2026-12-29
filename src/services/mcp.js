import { Store } from "../store/session.js";
import { assertToolPermission } from "./authorization.js";
const prefix = globalThis.window?.__AKUN_RUNTIME__?.ai?.prefix || "/__akun/ai";
let sequence = 0;
let initialized = "";
let initializing = null;
const binding = () => ({ host: Store.getHost(), token: Store.getToken() });
const sameSession = (session) =>
  session.host === Store.getHost() && session.token === Store.getToken();
export function canAutoApprove(tool, text) {
  if (/\b(jangan|batal|tidak|dont|don't|do not)\b/i.test(text)) return false;
  return tool.startsWith("create_")
    ? /\b(buat(?:kan)?|bikin|tambah(?:kan)?|catat(?:kan)?|rekam|create|add|record)\b/i.test(
        text,
      )
    : /\b(ubah(?:kan)?|ganti|edit|perbarui|update)\b/i.test(text);
}
export const isMutationRequest = (text) =>
  canAutoApprove("create_", text) || canAutoApprove("update_", text);

async function rpc(method, params, session, signal) {
  if (!sameSession(session))
    throw new Error(
      "Sesi berubah. Kirim ulang permintaan pada sesi yang aktif.",
    );
  const notification = method.startsWith("notifications/");
  const response = await fetch(prefix + "/mcp", {
    method: "POST",
    credentials: "omit",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(390000)])
      : AbortSignal.timeout(390000),
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: "Bearer " + session.token,
      "x-akun-target": session.host,
      "MCP-Protocol-Version": "2025-11-25",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      ...(notification ? {} : { id: ++sequence }),
      method,
      params,
    }),
  });
  if (notification && response.status === 202) return;
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(
      "Hasil tool tidak dapat dibaca. Periksa data sebelum mengulang.",
    );
  }
  if (!response.ok || data.error)
    throw new Error(
      data.error?.message || data.error || `MCP HTTP ${response.status}`,
    );
  if (data.result?.isError)
    throw new Error(
      data.result.content?.map((part) => part.text || "").join("\n") ||
        "Tool gagal.",
    );
  return data.result;
}
async function connect(session, signal) {
  const key = session.host + "\n" + session.token;
  if (initialized === key) return;
  if (!initializing || initializing.key !== key) {
    const promise = (async () => {
      await rpc(
        "initialize",
        {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "akunkeuangan-chat", version: "1.0.0" },
        },
        session,
        signal,
      );
      await rpc("notifications/initialized", {}, session, signal);
      initialized = key;
    })();
    initializing = { key, promise };
    promise.catch(() => {
      if (initializing?.promise === promise) initializing = null;
    });
  }
  await initializing.promise;
}
export async function prepareToolAction(action, signal) {
  const session = binding();
  await connect(session, signal);
  const result = await rpc(
    "tools/call",
    { name: "prepare_action", arguments: action },
    session,
    signal,
  );
  if (!sameSession(session))
    throw new Error("Sesi berubah. Ringkasan tidak dapat dipakai.");
  if (!result?.structuredContent?.fingerprint)
    throw new Error("Ringkasan persetujuan tidak valid.");
  return { ...result.structuredContent, session };
}
export async function executeToolAction(preview, requestId) {
  if (!sameSession(preview.session))
    throw new Error("Sesi berubah. Tindakan dibatalkan.");
  assertToolPermission(preview.tool, preview.session);
  const result = await rpc(
    "tools/call",
    {
      name: preview.tool,
      arguments: preview.arguments,
      _meta: {
        approval: {
          fingerprint: preview.fingerprint,
          expiresAt: preview.expiresAt,
          requestId,
        },
      },
    },
    preview.session,
  );
  if (!result?.structuredContent?.ok)
    throw new Error(
      "Hasil penyimpanan belum dapat dipastikan. Periksa data sebelum mengulang.",
    );
  return result.structuredContent;
}
