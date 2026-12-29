import { AgentError } from "./errors.js";

// Log fixed metadata only: never prompt text, backend bodies, tokens or URLs.
export function diagnose(error: unknown) {
  let current: any = error;
  let status: number | undefined;
  let known: AgentError | undefined;
  let modelRejected = false;
  for (let depth = 0; current && depth < 5; depth++, current = current.cause) {
    if (current instanceof AgentError) known ||= current;
    if (/model.{0,80}(not allowed|not found|not supported|does not exist|unknown)/i.test(String(current.message || ""))) modelRejected = true;
    const value = current.statusCode ?? current.status;
    if (Number.isInteger(value) && value >= 400 && value <= 599) status ||= value;
  }
  const code = known?.code || (modelRejected ? "PROVIDER_MODEL_NOT_ALLOWED" : undefined) ||
    ([401, 403].includes(status || 0) ? "PROVIDER_AUTH" :
      [402, 429].includes(status || 0) ? "PROVIDER_QUOTA_OR_RATE_LIMIT" :
        status ? "UPSTREAM_ERROR" : "AGENT_UNAVAILABLE");
  return { code, upstreamStatus: status, known };
}

export function agentEvent(
  enabled: boolean,
  traceId: string,
  event: string,
  phase: string,
  error?: unknown,
) {
  if (!enabled) return;
  const details = error ? diagnose(error) : undefined;
  console.log(JSON.stringify({
    service: "finance-agent", traceId, event, phase,
    ...(details ? { code: details.code, upstreamStatus: details.upstreamStatus } : {}),
  }));
}
