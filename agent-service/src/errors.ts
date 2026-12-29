export class AgentError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function errorResponse(error: unknown, traceId?: string): Response {
  const known = error instanceof AgentError;
  return Response.json(
    {
      code: known ? error.code : "AGENT_UNAVAILABLE",
      error: known
        ? error.message
        : "Asisten belum dapat merespons. Silakan coba kembali.",
      ...(traceId ? { traceId } : {}),
    },
    {
      status: known ? error.status : 503,
      headers: { "Cache-Control": "no-store", ...(traceId ? { "X-Agent-Trace-Id": traceId } : {}) },
    },
  );
}
