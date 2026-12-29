import { handleRequest as worker } from "../cloudflare/worker.js";

/** Backends the fixtures use; the site itself accepts only configured ones. */
const backends = [
  "https://api.example",
  "https://api.example/base",
  "https://backend.example",
  "https://one.example/base",
  "http://two.example:9090",
  "https://tunnel.ngrok-free.app",
  "https://tunnel.ngrok.app",
  "https://tunnel.ngrok-free.dev",
  "https://tunnel.ngrok.dev",
  "https://tunnel.ngrok.io",
];
const permitted = [
  {
    userRoles: [
      {
        userRoleFunctions: [
          {
            function: { functionName: "AI Chatbot" },
            accessLevel: { ident: 3 },
          },
        ],
      },
    ],
  },
];
/** The site with these backends, for a user who may use the AI chat. Tests of the
 * permission itself call the worker directly. */
export const handleRequest = async (request, env, assets) => {
  const upstream = globalThis.fetch;
  const fixture = (input, options) =>
    String(input?.url || input).endsWith("/fetchAuthorizedPermissionProfiles")
      ? Promise.resolve(Response.json(permitted))
      : upstream(input, options);
  if (new URL(request.url).pathname === "/__akun/ai/chat")
    globalThis.fetch = fixture;
  try {
    return await worker(
      request,
      { AKUN_ALLOWED_BACKENDS: backends.join(","), ...env },
      assets,
    );
  } finally {
    if (globalThis.fetch === fixture) globalThis.fetch = upstream;
  }
};
