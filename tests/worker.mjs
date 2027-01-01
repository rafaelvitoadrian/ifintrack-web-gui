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
/** The site with these backends. Tests of the list itself call the worker directly. */
export const handleRequest = (request, env, assets) =>
  worker(request, { AKUN_ALLOWED_BACKENDS: backends.join(","), ...env }, assets);
