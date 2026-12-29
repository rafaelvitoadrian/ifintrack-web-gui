export const productionApi = "https://api-ifintrack.rafaelvito.online";
/** Self-hosted Tebby; see AKUN_AGENT_PROXY in CLOUDFLARE.md. */
export const productionAgent = "https://ai-ifintrack.rafaelvito.online";

export function defaultApi(configured) {
  const host = configured?.trim().replace(/\/+$/, "");
  return !host || /^(?:http:\/\/)?192\.168\.100\.210:9090$/i.test(host)
    ? productionApi
    : host;
}
