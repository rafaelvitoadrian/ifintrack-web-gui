import { RequestContext } from "@mastra/core/request-context";
import { handleChatStream } from "@mastra/ai-sdk";
import { toAISdkMessages } from "@mastra/ai-sdk/ui";
import { createUIMessageStreamResponse } from "ai";
import { z } from "zod";
import { AgentError, errorResponse } from "./errors.js";
import { allowedTarget, boundedJson, checkOrigin } from "./security.js";
import type { AgentEnv } from "./security.js";
import { createFinanceClient, verifySession } from "./financial-tracker.js";
import type { FinanceRuntime } from "./runtime.js";
import { agentEvent, diagnose } from "./diagnostics.js";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const input = z
  .object({
    threadId: z.string().uuid(),
    messages: z.array(z.any()).min(1).max(80),
    id: z.string().max(200).optional(),
    trigger: z.enum(["submit-message", "regenerate-message"]).optional(),
    messageId: z.string().max(200).optional(),
  })
  .strict();
type Dependencies = {
  runtime: () => Promise<FinanceRuntime>;
  rateLimit: (resource: string) => Promise<void>;
  verify?: typeof verifySession;
  client?: typeof createFinanceClient;
  stream?: typeof handleChatStream;
};

export function createAgentHandler(env: AgentEnv, dependencies: Dependencies) {
  return async (request: Request): Promise<Response> => {
    const traceId = crypto.randomUUID();
    const diagnostics = env.AGENT_DIAGNOSTICS === "true";
    let phase = "origin";
    agentEvent(diagnostics, traceId, "request.started", phase);
    try {
      checkOrigin(request, env);
      const path = new URL(request.url).pathname.replace(
        /^\/__akun\/agent/,
        "",
      );
      const enabled = String(env.AGENT_ENABLED) === "true";
      if (path === "/config" && request.method === "GET")
        return json({ enabled, readOnly: true, version: "stage-1" });
      if (!enabled)
        throw new AgentError(
          503,
          "AGENT_DISABLED",
          "Asisten baru belum diaktifkan. Gunakan chat lama.",
        );
      if (request.method === "OPTIONS")
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin":
              request.headers.get("Origin") || new URL(request.url).origin,
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers":
              "Authorization, Content-Type, X-Akun-Target",
            Vary: "Origin",
          },
        });
      phase = "session";
      const bearer = request.headers.get("Authorization") || "";
      if (!/^Bearer\s+\S+$/i.test(bearer) || bearer.length > 8192)
        throw new AgentError(
          401,
          "LOGIN_REQUIRED",
          "Silakan login untuk menggunakan asisten.",
        );
      phase = "backend.allowlist";
      const target = allowedTarget(request.headers.get("x-akun-target"), env);
      const signal = AbortSignal.any([
        request.signal,
        AbortSignal.timeout(120_000),
      ]);
      phase = "session.verify";
      const session = await (dependencies.verify || verifySession)(
        target,
        bearer.replace(/^Bearer\s+/i, ""),
        signal,
      );
      phase = "rate-limit";
      if (request.method === "POST")
        await dependencies.rateLimit(session.resource);
      phase = "storage.init";
      const runtime = await dependencies.runtime();
      await runtime.ready;
      const { memory } = runtime;
      phase = "thread";
      if (path === "/threads" && request.method === "GET") {
        const result = await memory.listThreads({
          filter: { resourceId: session.resource },
          page: 0,
          perPage: 20,
          orderBy: { field: "updatedAt", direction: "DESC" },
        });
        return json({
          threads: result.threads.map((thread) => ({
            id: thread.id,
            title: thread.title,
            updatedAt: thread.updatedAt,
          })),
        });
      }
      if (path === "/threads" && request.method === "POST") {
        // The server alone chooses both resource and thread ID.
        const thread = await memory.createThread({
          threadId: crypto.randomUUID(),
          resourceId: session.resource,
          title: "Percakapan keuangan",
        });
        return json({ threadId: thread.id }, 201);
      }
      const history = path.match(/^\/threads\/([a-f0-9-]{36})$/i);
      const assertThread = async (threadId: string) => {
        const thread = await memory.getThreadById({ threadId });
        if (!thread || thread.resourceId !== session.resource)
          throw new AgentError(
            404,
            "THREAD_NOT_FOUND",
            "Percakapan tidak ditemukan pada sesi ini.",
          );
      };
      if (history && request.method === "GET") {
        await assertThread(history[1]);
        const stored = await memory.recall({
          threadId: history[1],
          resourceId: session.resource,
          page: 0,
          perPage: 80,
          orderBy: { field: "createdAt", direction: "DESC" },
        });
        const chronological = [...stored.messages].sort(
          (a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
        );
        return json({
          messages: toAISdkMessages(chronological, { version: "v7" }),
        });
      }
      if (path !== "/chat" || request.method !== "POST")
        throw new AgentError(404, "NOT_FOUND", "Endpoint tidak ditemukan.");
      const parsed = input.safeParse(await boundedJson(request));
      if (!parsed.success)
        throw new AgentError(400, "INVALID_INPUT", "Format pesan tidak valid.");
      const body = parsed.data;
      await assertThread(body.threadId);
      // Never accept client system messages, tool outputs, memory/resource IDs or
      // execution options. History comes only from this verified server thread.
      const lastUser = [...body.messages]
        .reverse()
        .find((message) => message?.role === "user");
      if (
        !lastUser ||
        !Array.isArray(lastUser.parts) ||
        lastUser.parts.length !== 1 ||
        lastUser.parts[0]?.type !== "text"
      )
        throw new AgentError(
          400,
          "INVALID_INPUT",
          "Kirim satu pesan teks tanpa lampiran.",
        );
      const text =
        typeof lastUser.parts[0].text === "string"
          ? lastUser.parts[0].text.trim()
          : "";
      if (!text || text.length > 2000)
        throw new AgentError(
          400,
          "INVALID_INPUT",
          "Pesan harus berisi 1–2000 karakter.",
        );
      phase = "finance.accounts";
      const client = (dependencies.client || createFinanceClient)(
        session,
        signal,
      );
      const accounts = (await client.accounts()).map((row) => ({
        id: row.id,
        name: String(row.name || "").slice(0, 120),
      }));
      const requestContext = new RequestContext<any>();
      requestContext.set("financeClient", client);
      requestContext.set("now", new Date());
      requestContext.set("timezone", env.AGENT_TIMEZONE || "Asia/Jakarta");
      requestContext.set("accounts", accounts);
      // Credentials exist in the client closure only, never serializable inputs,
      // prompt data, history, traces or tool results.
      phase = "provider.stream";
      agentEvent(diagnostics, traceId, "stream.started", phase);
      const stream = await (dependencies.stream || handleChatStream)({
        mastra: runtime.mastra,
        agentId: "finance-assistant",
        version: "v7",
        params: {
          messages: [
            {
              id: crypto.randomUUID(),
              role: "user",
              parts: [{ type: "text", text }],
            },
          ],
          memory: { resource: session.resource, thread: body.threadId },
          requestContext,
          maxSteps: 8,
          abortSignal: signal,
        },
        sendReasoning: false,
        includeSubAgentMetadata: false,
        onError: (error: unknown) => {
          const details = diagnose(error);
          agentEvent(diagnostics, traceId, "stream.failed", "provider-or-tool", error);
          const message = details.known?.message || (
            details.code === "PROVIDER_MODEL_NOT_ALLOWED" ? "Model AI belum diizinkan untuk API key layanan ini. Pengelola perlu memeriksa konfigurasi model." :
              details.code === "PROVIDER_AUTH" ? "Kredensial provider AI belum diterima. Hubungi pengelola layanan." :
                details.code === "PROVIDER_QUOTA_OR_RATE_LIMIT" ? "Kuota atau batas permintaan provider AI tercapai. Coba lagi nanti atau hubungi pengelola." :
                  "Analisis belum selesai. Periksa sesi atau coba lagi; tidak ada data yang diubah.");
          return `${message} Referensi: ${traceId}`;
        },
      });
      return createUIMessageStreamResponse({
        stream,
        headers: { "Cache-Control": "no-store", "X-Accel-Buffering": "no", "X-Agent-Trace-Id": traceId },
      });
    } catch (error) {
      agentEvent(diagnostics, traceId, "request.failed", phase, error);
      return errorResponse(error, traceId);
    }
  };
}
