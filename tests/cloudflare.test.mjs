import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedHosts, handleRequest as worker, targetUrl } from '../cloudflare/worker.js';
import { handleRequest } from './worker.mjs';
import backendHeaders from '../server/backend-headers.js';
import { normalizeHost, updateSession, getSnapshot } from '../src/store/session.js';

test('custom backend hosts preserve scheme, port and base path', () => {
  for (const [raw, expected] of [
    ['api.example.com:8080/root/', 'http://api.example.com:8080/root'],
    ['https://example.com/service/v1/', 'https://example.com/service/v1'],
    ['http://[::1]:9090/base', 'http://[::1]:9090/base'],
  ]) {
    assert.equal(targetUrl(raw), expected);
    assert.equal(normalizeHost(raw), expected);
  }
  for (const raw of ['https://user:pass@example.com', 'https://example.com?x=1', 'https://example.com/#part']) {
    assert.throws(() => targetUrl(raw));
    assert.throws(() => normalizeHost(raw));
  }
  updateSession({ host: 'https://yamanomusume.my.id/v1' });
  assert.equal(getSnapshot().host, 'https://yamanomusume.my.id/v1');
});

test('proxy forwards chosen target, query, token, binary body; removes routing and cookie headers', async () => {
  const original = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options, body: await new Response(options.body).text() });
    return new Response('backend', { status: 201, headers: { 'Set-Cookie': 'secret=1', 'Content-Type': 'text/plain' } });
  };
  try {
    for (const host of ['https://one.example/base/', 'http://two.example:9090']) {
      const response = await handleRequest(new Request('https://ui.example/__akun/api/v1/item?x=a%2Fb', {
        method: 'POST', body: 'payload', headers: { 'x-akun-target': host, Authorization: 'Bearer token', Cookie: 'ui=1', Origin: 'https://ui.example' },
      }), {}, () => { throw new Error('must not serve assets'); });
      assert.equal(response.status, 201);
      assert.equal(response.headers.get('set-cookie'), null);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
    assert.equal(requests[0].url, 'https://one.example/base/api/v1/item?x=a%2Fb');
    assert.equal(requests[1].url, 'http://two.example:9090/api/v1/item?x=a%2Fb');
    assert.equal(requests[0].options.headers.get('Authorization'), 'Bearer token');
    assert.equal(requests[0].options.headers.get('ngrok-skip-browser-warning'), null);
    assert.equal(requests[0].options.headers.get('x-akun-target'), null);
    assert.equal(requests[0].options.headers.get('cookie'), null);
    assert.equal(requests[0].body, 'payload');
    assert.equal(requests[0].options.redirect, 'manual');
  } finally { globalThis.fetch = original; }
});

test('proxy bypasses ngrok free warning page', async () => {
  const original = globalThis.fetch;
  let headers;
  globalThis.fetch = async (_url, options) => { headers = options.headers; return new Response('{}'); };
  try {
    for (const domain of ['tunnel.ngrok-free.app', 'tunnel.ngrok.app', 'tunnel.ngrok-free.dev', 'tunnel.ngrok.dev', 'tunnel.ngrok.io']) {
      await handleRequest(new Request('https://ui.example/__akun/api/test', { headers: { 'x-akun-target': 'https://' + domain } }), {}, () => { throw new Error('assets'); });
      assert.equal(headers.get('ngrok-skip-browser-warning'), '1', domain);
    }
  } finally { globalThis.fetch = original; }
});

test('ngrok bypass headers never match lookalike or unrelated domains', () => {
  for (const host of ['notngrok-free.app', 'ngrok-free.app.example.com', 'example.com'])
    assert.deepEqual(backendHeaders.ngrokHeaders('https://' + host), {});
});

test('invalid targets, cross origin requests and unreachable upstream return JSON errors', async () => {
  const assets = () => { throw new Error('unexpected assets'); };
  assert.equal((await handleRequest(new Request('https://ui.example/__akun/api/test'), {}, assets)).status, 400);
  assert.equal((await handleRequest(new Request('https://ui.example/__akun/api/test', { headers: { Origin: 'https://other.example' } }), {}, assets)).status, 403);
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error('private network'); };
    const response = await handleRequest(new Request('https://ui.example/__akun/api/test', { headers: { 'x-akun-target': 'https://api.example' } }), {}, assets);
    assert.equal(response.status, 502);
    assert.match((await response.json()).error, /Tunnel/);
    globalThis.fetch = async () => new Response(null, { status: 302, headers: { Location: 'https://elsewhere.example' } });
    assert.equal((await handleRequest(new Request('https://ui.example/__akun/api/test', { headers: { 'x-akun-target': 'https://api.example' } }), {}, assets)).status, 502);
  } finally { globalThis.fetch = original; }
});

test('HTML gets runtime config safely and never a secret key', async () => {
  const env = { AKUN_API_HOST: 'https://api.example/</script>', AKUN_AI_ENABLED: 'true', AKUN_AI_PROVIDER: 'custom', AKUN_AI_CUSTOM_BASE__URL: 'https://ai.example/v1', AKUN_AI_CUSTOM_API__KEY: 'secret-value', AKUN_AI_CUSTOM_MODEL: 'model' };
  const assets = async () => new Response('<html><!--AKUN_RUNTIME--></html>', { headers: { 'Content-Type': 'text/html', ETag: 'old' } });
  const response = await handleRequest(new Request('https://ui.example/'), env, assets);
  const html = await response.text();
  assert.match(html, /mode.*proxy/);
  assert.match(html, /\\u003c\/script>/);
  assert.doesNotMatch(html, /secret-value/);
  assert.equal(response.headers.get('etag'), null);
});

test('only configured backends are reachable', async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => { calls.push(String(input)); return Response.json({ data: [] }); };
  const env = { AKUN_API_HOST: 'https://api.example', AKUN_ALLOWED_BACKENDS: 'https://dev.example/, not a url://' };
  const assets = () => { throw new Error('unexpected assets'); };
  const send = (path, options) => worker(new Request('https://ui.example/__akun' + path, options), env, assets);
  try {
    assert.deepEqual(allowedHosts(env).slice(1), ['https://api.example', 'https://dev.example']);
    for (const target of ['https://attacker.example', 'http://api.example', 'https://api.example:8443', 'https://api.example/other', 'http://169.254.169.254']) {
      assert.equal((await send('/api/test', { headers: { 'x-akun-target': target } })).status, 403, target);
    }
    assert.deepEqual(calls, []);
    assert.equal((await send('/api/test', { headers: { 'x-akun-target': 'https://dev.example' } })).status, 200);
  } finally { globalThis.fetch = original; }
});

test('pages carry browser protection and only our own inline scripts may run', async () => {
  const page = '<html><!--AKUN_RUNTIME--><script>x()</script><script type="module" src="/a.js"></script></html>';
  const response = await worker(new Request('https://ui.example/'), {}, async () => new Response(page, { headers: { 'Content-Type': 'text/html' } }));
  const policy = response.headers.get('content-security-policy');
  const nonce = policy.match(/script-src 'self' 'nonce-([\w-]+)'/)[1];
  assert.match(policy, /frame-ancestors 'none'/);
  assert.equal((await response.text()).split(`<script nonce="${nonce}"`).length, 4);
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  const file = await worker(new Request('https://ui.example/a.js'), {}, async () => new Response('1', { headers: { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' } }));
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(file.headers.get('access-control-allow-origin'), null);
  assert.match(file.headers.get('strict-transport-security'), /max-age/);
});

test('a backend answer never runs as a page of this site', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('<script>steal()</script>', { headers: { 'Content-Type': 'text/html', 'Content-Security-Policy': "default-src *", 'Access-Control-Allow-Origin': '*' } });
  const assets = () => { throw new Error('assets'); };
  try {
    for (const path of ['/__akun/api/x', '/__akun/agent/threads', '/__ping']) {
      const response = await worker(new Request('https://ui.example' + path, { headers: { 'x-akun-target': 'https://api.example' } }), { AKUN_API_HOST: 'https://api.example', AKUN_MASTRA_ENABLED: 'true' }, assets);
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'; sandbox", path);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff', path);
      assert.equal(response.headers.get('access-control-allow-origin'), null, path);
    }
  } finally { globalThis.fetch = original; }
});

test('gateway refuses transaction amounts that are not positive', async () => {
  const original = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (_url, options) => { sent.push(await new Response(options.body).text()); return new Response('{}'); };
  const write = (method, body) => worker(new Request('https://ui.example/__akun/api/v1/transaksikeuangan', { method, body }), { AKUN_API_HOST: 'https://api.example' });
  try {
    for (const method of ['POST', 'PUT'])
      for (const body of ['{"nominal":-5000}', '{"nominal":0}', '{"nominal":"-1"}', '{}', 'not json'])
        assert.deepEqual(await (await write(method, body)).json(), { error: 'Nominal harus lebih besar dari 0.' }, method + ' ' + body);
    assert.equal(sent.length, 0);
    assert.equal((await write('POST', '{"nominal":2500.5,"name":"kopi"}')).status, 200);
    assert.deepEqual(sent, ['{"nominal":2500.5,"name":"kopi"}']);
  } finally { globalThis.fetch = original; }
});

test('gateway names the real client only to the default backend and never trusts the browser', async () => {
  const original = globalThis.fetch;
  let headers;
  globalThis.fetch = async (_url, options) => { headers = options.headers; return new Response('{}'); };
  const call = (env, target) => worker(new Request('https://ui.example/__akun/api/v1/user/loginv2', {
    method: 'POST', body: 'x', headers: { 'CF-Connecting-IP': '203.0.113.7', 'x-akun-client-ip': '1.1.1.1', 'x-akun-gateway-secret': 'forged', ...(target && { 'x-akun-target': target }) },
  }), env);
  try {
    await call({ AKUN_GATEWAY_SECRET: 's3cret', AKUN_API_HOST: 'https://api.example' });
    assert.equal(headers.get('x-akun-client-ip'), '203.0.113.7');
    assert.equal(headers.get('x-akun-gateway-secret'), 's3cret');
    for (const [env, target] of [[{}, undefined], [{ AKUN_GATEWAY_SECRET: 's3cret', AKUN_ALLOWED_BACKENDS: 'https://other.example' }, 'https://other.example']]) {
      await call(env.AKUN_ALLOWED_BACKENDS ? env : { ...env, AKUN_API_HOST: 'https://api.example' }, target);
      assert.equal(headers.get('x-akun-client-ip'), null);
      assert.equal(headers.get('x-akun-gateway-secret'), null);
    }
  } finally { globalThis.fetch = original; }
});
