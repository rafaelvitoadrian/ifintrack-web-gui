import { defaultApi, productionAgent, productionApi } from "../src/services/backend.js";
import { Readable } from "node:stream";
import { Buffer } from "node:buffer";
import ai from "../server/ai.js";
import mcp from "../server/mcp.js";
import backendHeaders from "../server/backend-headers.js";
import security from "../server/security-headers.js";

const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export function targetUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) throw new Error("Isi alamat backend pada form Server.");
  const url = new URL(/^https?:\/\//i.test(value) ? value : "http://" + value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw new Error("Gunakan URL HTTP/HTTPS tanpa kredensial, query, atau fragment.");
  return url.href.replace(/\/+$/, "");
}

/** Backends this site may contact. Any other address would make it an open proxy. */
export function allowedHosts(env) {
  const configured = [productionApi, defaultApi(env.AKUN_API_HOST), env.AKUN_DAILY_SCHEDULE_HOST, ...String(env.AKUN_ALLOWED_BACKENDS || '').split(',')];
  return [...new Set(configured.flatMap((raw) => {
    try { return [targetUrl(raw)]; } catch { return []; }
  }))];
}

function allowedTarget(raw, env) {
  const target = targetUrl(raw);
  if (!allowedHosts(env).includes(target))
    throw Object.assign(new Error('Server ini tidak diizinkan. Gunakan alamat server bawaan atau hubungi pengelola.'), { status: 403 });
  return target;
}

function aiConfig(env) {
  const values = Object.fromEntries(Object.entries(env).filter(([key]) => key.startsWith("ai.")));
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith("AKUN_AI_")) {
      // Double underscore represents a hyphen: CUSTOM_BASE__URL -> ai.custom.base-url.
      values['ai.' + key.slice(8).toLowerCase().replaceAll('__', '-').replaceAll('_', '.')] = value;
    }
  }
  values['ai.enabled'] ??= 'false';
  return ai.buildAiConfig({ envFile: '/nonexistent/ai.env', env: values, log: () => {} });
}

/** Daily counts for the old chat, kept in Cloudflare's cache: no database is needed, but
 * each data centre counts for itself. */
function usageStore(origin) {
  const cache = globalThis.caches?.default;
  if (!cache) return undefined;
  const at = (key) => `${origin}/__akun/ai/usage/${key}`;
  return {
    read: async (key) => Number(await (await cache.match(at(key)))?.text()) || 0,
    write: (key, count) => cache.put(at(key), new Response(String(count), { headers: { 'Cache-Control': 'public, max-age=86400' } })),
  };
}

async function aiRequest(request, url, env) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return json({ error: 'Origin tidak diizinkan.' }, 403);
  const cfg = aiConfig(env);
  if (url.pathname === '/__akun/ai/mcp') {
    try { allowedTarget(request.headers.get('x-akun-target'), env); }
    catch (error) { return json({ error: error.message }, error.status || 400); }
    const reader = request.body?.getReader();
    const chunks = []; let size = 0;
    if (reader) while (true) {
      const next = await reader.read(); if (next.done) break;
      size += next.value.byteLength;
      if (size > 65536) { await reader.cancel(); return json({ error: 'Permintaan MCP terlalu besar.' }, 413); }
      chunks.push(Buffer.from(next.value));
    }
    const result = await mcp.handleHttp({ method: request.method, headers: request.headers, origin: url.origin, body: Buffer.concat(chunks).toString(), enabled: cfg.enabled });
    return result.body == null ? new Response(null, { status: result.status }) : json(result.body, result.status);
  }
  let response;
  const ctx = {
    cfg,
    usage: usageStore(url.origin),
    log: (event, details = {}) => {
      if (event === 'ai.trace') {
        const safe = Object.fromEntries(['traceId', 'event', 'provider', 'model', 'reason', 'status', 'durationMs', 'actions', 'outputChars', 'next', 'attempt', 'retry', 'finishReason'].filter(key => details[key] !== undefined).map(key => [key, details[key]]));
        console.log(JSON.stringify({ service: 'akunkeuangan-ai', ...safe }));
        return;
      }
      // The Node gateway's diagnostic strings can contain upstream response
      // bodies or user/account details. Map them to fixed labels before logging.
      const value = String(event || '');
      const category = value.startsWith('ai: gagal ambil konteks') ? 'context.failure'
        : value.startsWith('ai: provider gagal') ? 'provider.failure'
        : value.startsWith('ai: fallback custom gagal') ? 'fallback.failure'
        : value.startsWith('ai: 9router gagal') ? 'fallback.started'
        : value.startsWith('ai: model ') ? 'model.retry'
        : value.startsWith('ai: ') ? 'gateway.retry'
        : 'gateway.event';
      console.log(JSON.stringify({
        service: 'akunkeuangan-ai', event: category,
        method: request.method, path: url.pathname,
        ...(Number.isInteger(details.status) ? { status: details.status } : {}),
        ...(Number.isFinite(details.durationMs) ? { durationMs: details.durationMs } : {}),
      }));
    },
    sendJson: (_res, status, data) => { response = json(data, status); },
  };
  if (url.pathname === '/__akun/ai/config' && request.method === 'GET') {
    // Public endpoint: say what works, not where the provider is.
    return json({ enabled: cfg.enabled, vision: { enabled: ai.visionReady(cfg) }, active: { ready: ai.activeProvider(cfg).ready } });
  }
  if (url.pathname !== '/__akun/ai/chat' || request.method !== 'POST') return json({ error: 'Not found' }, 404);
  const startedAt = Date.now();
  ctx.log('chat.request');
  // Bound streamed input before adapting to the existing gateway.
  const reader = request.body?.getReader();
  const chunks = [];
  let size = 0;
  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 5 * 1024 * 1024) {
        await reader.cancel();
        response = json({ error: 'Body terlalu besar' }, 413);
        ctx.log('chat.rejected');
        return response;
      }
      chunks.push(Buffer.from(value));
    }
  }
  const body = Buffer.concat(chunks);
  try {
    const parsed = JSON.parse(body.toString() || '{}');
    // The backend verifies the login token before the AI key is used, so only a trusted one may do it.
    parsed.target = allowedTarget(parsed.target, env);
    const req = Readable.from([Buffer.from(JSON.stringify(parsed))]);
    await ai.handleChat(req, {}, url, ctx);
    response ||= json({ error: 'Gateway AI gagal.' }, 502);
    ctx.log(response.status < 400 ? 'chat.success' : 'chat.failure', {
      status: response.status, durationMs: Date.now() - startedAt,
    });
    return response;
  } catch (error) {
    response = json({ error: error.message }, error.status || 400);
    ctx.log('chat.rejected', {
      status: response.status, durationMs: Date.now() - startedAt,
    });
    return response;
  }
}

/** Tebby's address, set only by the site's owner; null means the FINANCE_AGENT Worker. */
function agentOrigin(env) {
  const raw = String(env.AKUN_AGENT_PROXY || '').trim() || productionAgent;
  if (raw === 'binding') return null;
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash) return url.origin;
  } catch { /* Reported by the caller. */ }
  return '';
}

/** True when chat has somewhere to go: a self-hosted address or the Worker. */
function agentReady(env) {
  if (env.AKUN_MASTRA_ENABLED !== 'true') return false;
  const origin = agentOrigin(env);
  return origin === null ? typeof env.FINANCE_AGENT?.fetch === 'function' : origin !== '';
}

async function agentRequest(request, url, env) {
  if (!agentReady(env)) return json({ error: 'Asisten baru belum diaktifkan. Gunakan chat lama.' }, 503);
  const target = agentOrigin(env);
  if (target === null) return env.FINANCE_AGENT.fetch(request);
  // The other server cannot see that this is the same site, so check it here.
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return json({ error: 'Origin tidak diizinkan.' }, 403);
  const headers = new Headers();
  for (const key of ['accept', 'authorization', 'content-type', 'x-akun-target', 'x-file-name']) {
    const value = request.headers.get(key);
    if (value != null) headers.set(key, value);
  }
  try {
    const upstream = await fetch(target + url.pathname + url.search, {
      method: request.method, headers,
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
      // Never follow a redirect with the user's token; stop when the user does.
      redirect: 'manual', signal: request.signal,
    });
    if (upstream.status >= 300 && upstream.status < 400) return json({ error: 'Alamat asisten mengarahkan ke URL lain.' }, 502);
    const responseHeaders = new Headers(upstream.headers);
    responseHeaders.delete('set-cookie');
    responseHeaders.set('Cache-Control', 'no-store');
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch { return json({ error: 'Asisten belum dapat dihubungi. Gunakan chat lama.' }, 502); }
}

/** Browser protection for every page, file and proxied answer. */
function protect(headers, options) {
  headers.delete('Access-Control-Allow-Origin');
  for (const [key, value] of Object.entries(security.securityHeaders(options))) headers.set(key, value);
  return headers;
}

export async function handleRequest(request, env, assets) {
  const response = await route(request, env, assets);
  if (!new URL(request.url).pathname.startsWith('/__')) return response;
  // Whatever a backend answers, the browser must not run it as a page of this site.
  return new Response(response.body, { status: response.status, headers: protect(new Headers(response.headers), { api: true }) });
}

/** Transaction writes whose amount the gateway checks before the backend sees them. */
const transactionWrite = /^\/api\/v1\/transaksikeuangan\/?$/i;

/** The body to forward, or the answer to give when the amount is not positive. */
async function checkedTransaction(request) {
  const reader = request.body?.getReader();
  const chunks = []; let size = 0;
  if (reader) while (true) {
    const next = await reader.read(); if (next.done) break;
    size += next.value.byteLength;
    if (size > 65536) { await reader.cancel(); return { refused: json({ error: 'Permintaan transaksi terlalu besar.' }, 413) }; }
    chunks.push(Buffer.from(next.value));
  }
  const body = Buffer.concat(chunks);
  let nominal;
  try { nominal = JSON.parse(body.toString()).nominal; } catch { /* Refused below. */ }
  if (!(Number(nominal) > 0)) return { refused: json({ error: 'Nominal harus lebih besar dari 0.' }, 400) };
  return { body };
}

/** Tell our own backend who is really calling, so it can limit logins per visitor. */
function identifyClient(headers, target, env) {
  const ip = headers.get('CF-Connecting-IP');
  // Never pass on what the browser itself put in these headers.
  headers.delete('x-akun-client-ip');
  headers.delete('x-akun-gateway-secret');
  if (!env.AKUN_GATEWAY_SECRET || !ip || target !== targetUrl(defaultApi(env.AKUN_API_HOST))) return;
  headers.set('x-akun-client-ip', ip);
  headers.set('x-akun-gateway-secret', env.AKUN_GATEWAY_SECRET);
}

async function route(request, env, assets) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/__akun/agent/')) return agentRequest(request, url, env);
  if (url.pathname === '/__ping') return json({ ui: 'up', mode: 'proxy' });
  if (url.pathname.startsWith('/__akun/ai/')) return aiRequest(request, url, env);
  if (url.pathname.startsWith('/__akun/')) {
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return json({ error: 'Origin tidak diizinkan.' }, 403);
    let target;
    try { target = allowedTarget(request.headers.get('x-akun-target') || (env.AKUN_API_HOST && defaultApi(env.AKUN_API_HOST)), env); }
    catch (error) { return json({ error: error.message }, error.status || 400); }
    const headers = new Headers(request.headers);
    for (const key of ['host', 'cookie', 'origin', 'referer', 'x-akun-target', 'connection', 'content-length']) headers.delete(key);
    // Ngrok free tunnels show an interstitial HTML warning unless this header
    // is present. The backend contract expects JSON, so bypass that page.
    for (const [key, value] of Object.entries(backendHeaders.ngrokHeaders(target))) headers.set(key, value);
    identifyClient(headers, target, env);
    const path = url.pathname.slice('/__akun'.length);
    let body = ['GET', 'HEAD'].includes(request.method) ? undefined : request.body;
    if (['POST', 'PUT'].includes(request.method) && transactionWrite.test(path)) {
      const checked = await checkedTransaction(request);
      if (checked.refused) return checked.refused;
      body = checked.body;
    }
    try {
      const upstream = await fetch(target + path + url.search, {
        method: request.method, headers,
        body,
        redirect: 'manual', signal: AbortSignal.timeout(240000),
      });
      const responseHeaders = new Headers(upstream.headers);
      for (const key of ['set-cookie', 'access-control-allow-origin', 'access-control-allow-credentials']) responseHeaders.delete(key);
      responseHeaders.set('Cache-Control', 'no-store');
      // Never follow upstream redirects with the user's authentication headers.
      if (upstream.status >= 300 && upstream.status < 400) return json({ error: 'Backend mengarahkan ke URL lain. Masukkan URL backend tujuan akhir pada form Server.' }, 502);
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    } catch { return json({ error: 'Backend tidak dapat dijangkau dari Cloudflare. Gunakan alamat publik atau Cloudflare Tunnel.' }, 502); }
  }
  const response = await assets(request);
  if (!response.headers.get('Content-Type')?.includes('text/html'))
    return new Response(response.body, { status: response.status, headers: protect(new Headers(response.headers)) });
  const runtime = { mode: 'proxy', appMode: env.AKUN_APP_MODE === 'development' ? 'development' : 'production', proxyPrefix: '/__akun', proxyTargetHeader: 'x-akun-target', defaultHost: defaultApi(env.AKUN_API_HOST), allowedHosts: allowedHosts(env), dailyScheduleHost: env.AKUN_DAILY_SCHEDULE_HOST || '', ai: { enabled: aiConfig(env).enabled, prefix: '/__akun/ai', agentEnabled: agentReady(env) } };
  const nonce = crypto.randomUUID();
  const script = '<script>window.__AKUN_RUNTIME__=' + JSON.stringify(runtime).replaceAll('<', '\\u003c') + ';</script>';
  const html = security.nonceScripts((await response.text()).replace('<!--AKUN_RUNTIME-->', script), nonce);
  const headers = protect(new Headers(response.headers), { nonce });
  headers.delete('Content-Length');
  headers.delete('ETag');
  headers.set('Cache-Control', 'no-store');
  return new Response(request.method === 'HEAD' ? null : html, { status: response.status, headers });
}

export default { fetch: (request, env) => handleRequest(request, env, (req) => env.ASSETS.fetch(req)) };
