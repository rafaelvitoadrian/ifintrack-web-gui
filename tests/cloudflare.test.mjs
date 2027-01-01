import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedHosts, handleRequest as worker, targetUrl } from '../cloudflare/worker.js';
import { handleRequest } from './worker.mjs';
import { readAIResponse } from '../src/services/ai.js';
import ai from '../server/ai.js';
import stream from '../server/ai-stream.js';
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

test('HTML gets runtime config safely; AI config never returns secret keys', async () => {
  const env = { AKUN_API_HOST: 'https://api.example/</script>', AKUN_AI_ENABLED: 'true', AKUN_AI_PROVIDER: 'custom', AKUN_AI_CUSTOM_BASE__URL: 'https://ai.example/v1', AKUN_AI_CUSTOM_API__KEY: 'secret-value', AKUN_AI_CUSTOM_MODEL: 'model' };
  const assets = async () => new Response('<html><!--AKUN_RUNTIME--></html>', { headers: { 'Content-Type': 'text/html', ETag: 'old' } });
  const response = await handleRequest(new Request('https://ui.example/'), env, assets);
  const html = await response.text();
  assert.match(html, /mode.*proxy/);
  assert.match(html, /\\u003c\/script>/);
  assert.doesNotMatch(html, /secret-value/);
  assert.equal(response.headers.get('etag'), null);
  const config = await handleRequest(new Request('https://ui.example/__akun/ai/config'), env, assets);
  const data = await config.json();
  assert.equal(data.active.ready, true);
  assert.doesNotMatch(JSON.stringify(data), /ai\.example/, 'the provider address stays private');
  assert.doesNotMatch(JSON.stringify(data), /secret-value/);
  const disabled = await handleRequest(new Request('https://ui.example/__akun/ai/chat', { method: 'POST', body: JSON.stringify({ target: 'https://api.example' }) }), {}, assets);
  assert.equal(disabled.status, 503);
});

test('AI reads the selected backend base path and sends only verified transactions to provider', async () => {
  const original = globalThis.fetch;
  const backendCalls = [];
  let providerRequest;
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    if (url.host === 'ai.example') {
      providerRequest = { options, body: JSON.parse(options.body) };
      return Response.json({ choices: [{ message: { content: 'Analisis berhasil.' } }] });
    }
    backendCalls.push({ url: url.href, headers: options.headers });
    if (url.pathname === '/base/api/v1/akunkeuangan') return Response.json({ data: [{ id: 1, name: 'Kas' }] });
    if (url.pathname === '/base/api/v1/akunkeuangan/1') return Response.json({ id: 1, name: 'Kas' });
    if (url.pathname.endsWith('/category/lists')) return Response.json({ data: [] });
    if (url.pathname.endsWith('/transaksikeuangan/lists')) return Response.json({ data: [
      { id: 11, idAkunKeuangan: 1, nominal: 50, jenis: 2, description: 'owned' },
      { id: 12, idAkunKeuangan: 2, nominal: 999, jenis: 2, description: 'other-account-secret' },
    ] });
    throw new Error('Unexpected URL ' + url);
  };
  try {
    const env = { AKUN_AI_ENABLED: 'true', AKUN_AI_PROVIDER: 'custom', AKUN_AI_CUSTOM_BASE__URL: 'https://ai.example/v1', AKUN_AI_CUSTOM_API__KEY: 'provider-secret', AKUN_AI_CUSTOM_MODEL: 'model', AKUN_AI_RETRY__COUNT: '0' };
    const response = await handleRequest(new Request('https://ui.example/__akun/ai/chat', {
      method: 'POST', body: JSON.stringify({ target: 'https://api.example/base', token: 'user-token', question: 'Berapa pengeluaran?', history: [], accountIds: [999] }),
    }), env, () => { throw new Error('Unexpected assets'); });
    const data = await response.json();
    assert.equal(response.status, 200, JSON.stringify(data));
    assert.equal(data.answer, 'Analisis berhasil.');
    assert.equal(data.stats.rowsSent, 1);
    assert.equal(backendCalls.length, 3);
    assert.ok(backendCalls.every(call => call.url.startsWith('https://api.example/base/api/')));
    assert.ok(backendCalls.every(call => call.headers.Authorization === 'Bearer user-token'));
    assert.equal(providerRequest.options.headers.Authorization, 'Bearer provider-secret');
    assert.equal(providerRequest.body.max_tokens, 2048);
    assert.ok(!backendCalls.some(call => call.url.includes('999')));
    assert.doesNotMatch(JSON.stringify(providerRequest.body), /user-token|other-account-secret|999/);
  } finally { globalThis.fetch = original; }
});

test('AI config without numeric variables keeps usable timeout and token defaults', () => {
  const cfg = ai.buildAiConfig({ envFile: 'missing.env', env: {}, log: () => {} });
  assert.equal(cfg.custom.timeoutMs, 240000);
  assert.equal(cfg.custom.maxTokens, 2048);
});

test('HTML gateway errors are shown as HTTP failures instead of JSON syntax errors', async () => {
  await assert.rejects(readAIResponse(new Response('<!DOCTYPE html><h1>Worker error</h1>', { status: 500 })), /non-JSON \(HTTP 500\)/);
  await assert.rejects(readAIResponse(Response.json({ error: 'Sesi kedaluwarsa' }, { status: 401 })), /Sesi kedaluwarsa/);
  assert.deepEqual(await readAIResponse(Response.json({ answer: 'OK' })), { answer: 'OK' });
});

test('large transaction streams retain bounded samples but count every owned transaction', async () => {
  const encoder = new TextEncoder();
  const count = 10000;
  let i = -1;
  const body = new ReadableStream({ pull(controller) {
    if (i === -1) { controller.enqueue(encoder.encode('{"data":[')); i++; return; }
    if (i === count) { controller.enqueue(encoder.encode(']}')); controller.close(); return; }
    controller.enqueue(encoder.encode((i ? ',' : '') + JSON.stringify({ id: i++, idAkunKeuangan: 1, nominal: 5, jenis: 2, name: 'Kopi ☕', transactionDate: '2026-10-17', category: { id: 3 }, revisions: 'x'.repeat(1024) })));
  } });
  const result = await stream.readTransactions(new Response(body), 1, true, 3);
  assert.equal(result.stats.total, count);
  assert.equal(result.stats.expense, count * 5);
  assert.equal(result.rows.length, 3);
  assert.equal(result.rows[0].name, 'Kopi ☕');
  assert.equal(result.rows[0].revisions, undefined);
  assert.equal(result.monthly[0].expense, count * 5);
  assert.equal(result.categoryTotals[0].id, 3);
});

test('incomplete transaction JSON never yields a partial financial total', async () => {
  await assert.rejects(stream.readTransactions(new Response('{"data":[{"id":1,"idAkunKeuangan":1,"nominal":50,"jenis":2},'), 1, true), /tidak lengkap/);
  await assert.rejects(stream.readTransactions(Response.json({ error: 'backend error' }), 1, true), /tidak lengkap/);
  await assert.rejects(stream.readTransactions(Response.json({ data: null }), 1, true), /tidak lengkap/);
  assert.equal((await stream.readTransactions(Response.json({ data: [] }), 1, true)).stats.total, 0);
});

test('intentional read limits explicitly mark incomplete totals', async () => {
  const encoder = new TextEncoder();
  let index = 0;
  const body = new ReadableStream({ pull(controller) {
    if (index === 0) { controller.enqueue(encoder.encode('{"data":[')); index++; return; }
    controller.enqueue(encoder.encode((index === 1 ? '' : ',') + JSON.stringify({ id: index++, idAkunKeuangan: 1, nominal: 10, jenis: 2 })));
  } });
  const result = await stream.readTransactions(new Response(body), 1, true, 1, { maxRows: 3 });
  assert.equal(result.stats.partial, true);
  assert.equal(result.stats.total, 3);
  assert.equal(result.stats.expense, 30);
  assert.equal(result.rows.length, 1);
});

test('browser summaries verify ownership and avoid downloading large transactions in Worker', async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, options) => {
    const url = String(input); calls.push(url);
    if (url === 'https://backend.example/api/v1/akunkeuangan') return Response.json({ data: [{ id: 1, name: 'Kas' }] });
    if (url === 'https://provider.example/v1/chat/completions') return Response.json({ choices: [{ message: { content: 'Total pengeluaran Rp500.' } }] });
    throw new Error('Unexpected fetch: ' + url);
  };
  const env = { AKUN_AI_ENABLED: 'true', AKUN_AI_PROVIDER: 'custom', AKUN_AI_CUSTOM_BASE__URL: 'https://provider.example/v1', AKUN_AI_CUSTOM_API__KEY: 'test-key', AKUN_AI_CUSTOM_MODEL: 'model', AKUN_AI_RETRY__COUNT: '0' };
  const prepared = [{ id: 1, categories: {}, transaksi: [], fullStats: { total: 100, income: 0, expense: 500, topCategories: [] }, monthly: [] }];
  const send = (entries) => handleRequest(new Request('https://ui.example/__akun/ai/chat', { method: 'POST', body: JSON.stringify({ target: 'https://backend.example', token: 'session', question: 'Total?', prepared: entries }) }), env, () => { throw new Error('assets'); });
  try {
    const response = await send(prepared);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.stats.expense, 500);
    assert.equal(data.stats.total, 100);
    assert.equal(calls.length, 2);
    assert.equal((await send([{ ...prepared[0], id: 999 }])).status, 403);
    assert.equal(calls.length, 3, 'unowned contexts must never reach the AI provider');
  } finally { globalThis.fetch = original; }
});

test('provider model and context limit failures return useful errors without leaking provider payloads', async () => {
  const original = globalThis.fetch;
  let errorCode = 'model_not_allowed';
  globalThis.fetch = async (input) => String(input).includes('/akunkeuangan')
    ? Response.json({ data: [{ id: 1, name: 'Kas' }] })
    : Response.json({ error: { code: errorCode, message: 'private-provider-details' } }, { status: errorCode === 'model_not_allowed' ? 403 : 413 });
  const env = { AKUN_AI_ENABLED: 'true', AKUN_AI_PROVIDER: 'custom', AKUN_AI_CUSTOM_BASE__URL: 'https://provider.example/v1', AKUN_AI_CUSTOM_API__KEY: 'test-key', AKUN_AI_CUSTOM_MODEL: 'model', AKUN_AI_RETRY__COUNT: '0' };
  const request = () => new Request('https://ui.example/__akun/ai/chat', { method: 'POST', body: JSON.stringify({ target: 'https://backend.example', token: 'session', question: 'Total?', prepared: [{ id: 1, categories: {}, transaksi: [], fullStats: { total: 0, income: 0, expense: 0, topCategories: [] }, monthly: [] }] }) });
  try {
    const denied = await handleRequest(request(), env, () => {});
    const data = await denied.json();
    assert.match(data.error, /tidak diizinkan/);
    assert.doesNotMatch(data.error, /private-provider-details|test-key/);
    errorCode = 'context_length_exceeded';
    assert.match((await (await handleRequest(request(), env, () => {})).json()).error, /Konteks melebihi/);
  } finally { globalThis.fetch = original; }
});

test('only configured backends are reachable, for the API, chat and MCP', async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => { calls.push(String(input)); return Response.json({ data: [] }); };
  const env = { AKUN_API_HOST: 'https://api.example', AKUN_ALLOWED_BACKENDS: 'https://dev.example/, not a url://', AKUN_AI_ENABLED: 'true', AKUN_AI_PROVIDER: 'custom', AKUN_AI_CUSTOM_BASE__URL: 'https://ai.example/v1', AKUN_AI_CUSTOM_API__KEY: 'provider-secret', AKUN_AI_CUSTOM_MODEL: 'model' };
  const assets = () => { throw new Error('unexpected assets'); };
  const send = (path, options) => worker(new Request('https://ui.example/__akun' + path, options), env, assets);
  try {
    assert.deepEqual(allowedHosts(env).slice(1), ['https://api.example', 'https://dev.example']);
    for (const target of ['https://attacker.example', 'http://api.example', 'https://api.example:8443', 'https://api.example/other', 'http://169.254.169.254']) {
      assert.equal((await send('/api/test', { headers: { 'x-akun-target': target } })).status, 403, target);
      assert.equal((await send('/ai/mcp', { method: 'POST', body: '{}', headers: { 'x-akun-target': target, Authorization: 'Bearer t' } })).status, 403, target);
      assert.equal((await send('/ai/chat', { method: 'POST', body: JSON.stringify({ target, token: 'anything', question: 'Halo' }) })).status, 403, target);
    }
    assert.deepEqual(calls, []);
    assert.equal((await send('/api/test', { headers: { 'x-akun-target': 'https://dev.example' } })).status, 200);
    assert.equal((await send('/ai/chat', { method: 'POST', body: '{}', headers: { Origin: 'https://other.example' } })).status, 403);
  } finally { globalThis.fetch = original; }
});

test('the AI key is never used for a login the backend rejects', async () => {
  const original = globalThis.fetch;
  let provider = 0;
  globalThis.fetch = async (input) => {
    if (new URL(input).host === 'ai.example') { provider++; return Response.json({ choices: [{ message: { content: 'x' } }] }); }
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  };
  const env = { AKUN_API_HOST: 'https://api.example', AKUN_AI_ENABLED: 'true', AKUN_AI_PROVIDER: 'custom', AKUN_AI_CUSTOM_BASE__URL: 'https://ai.example/v1', AKUN_AI_CUSTOM_API__KEY: 'provider-secret', AKUN_AI_CUSTOM_MODEL: 'model', AKUN_AI_RETRY__COUNT: '0' };
  try {
    for (const extra of [{}, { prepared: [] }, { toolMode: true }, { toolMode: true, toolContextOnly: true }, { toolMode: true, prepared: [] }]) {
      const response = await worker(new Request('https://ui.example/__akun/ai/chat', { method: 'POST', body: JSON.stringify({ target: 'https://api.example', token: 'anything', question: 'Halo', ...extra }) }), env, () => { throw new Error('assets'); });
      assert.ok(response.status >= 400, JSON.stringify(extra));
    }
    assert.equal(provider, 0);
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
    for (const path of ['/__akun/api/x', '/__akun/agent/threads', '/__akun/ai/config', '/__ping']) {
      const response = await worker(new Request('https://ui.example' + path, { headers: { 'x-akun-target': 'https://api.example' } }), { AKUN_API_HOST: 'https://api.example', AKUN_MASTRA_ENABLED: 'true' }, assets);
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'; sandbox", path);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff', path);
      assert.equal(response.headers.get('access-control-allow-origin'), null, path);
    }
  } finally { globalThis.fetch = original; }
});

test('the old chat needs AI permission and stops at the daily limit', async () => {
  const original = globalThis.fetch;
  let provider = 0;
  let level = 3;
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.host === 'ai.example') { provider++; return Response.json({ choices: [{ message: { content: 'Halo juga' } }] }); }
    if (url.pathname.endsWith('/fetchAuthorizedPermissionProfiles'))
      return level ? Response.json([{ userRoles: [{ userRoleFunctions: [{ function: { functionName: 'AI Chatbot' }, accessLevel: { ident: level } }] }] }]) : new Response('', { status: 500 });
    return Response.json([{ id: 42, name: 'Kas' }]);
  };
  const env = { AKUN_API_HOST: 'https://api.example', AKUN_AI_ENABLED: 'true', AKUN_AI_PROVIDER: 'custom', AKUN_AI_CUSTOM_BASE__URL: 'https://ai.example/v1', AKUN_AI_CUSTOM_API__KEY: 'provider-secret', AKUN_AI_CUSTOM_MODEL: 'model', AKUN_AI_DAILY__LIMIT: '2' };
  const token = (sub, issued) => `h.${Buffer.from(JSON.stringify({ sub, iat: issued })).toString('base64url')}.s`;
  const ask = async (who) => {
    const response = await worker(new Request('https://ui.example/__akun/ai/chat', { method: 'POST', body: JSON.stringify({ target: 'https://api.example', token: who, question: 'Halo', prepared: [{ id: 42, transaksi: [], categories: {}, monthly: [], fullStats: { total: 0, income: 0, expense: 0, topCategories: [] } }] }) }), env, () => { throw new Error('assets'); });
    return [response.status, (await response.json()).code];
  };
  try {
    level = 2; // View only
    assert.deepEqual(await ask(token('limit@example.test', 1)), [403, 'AI_FORBIDDEN']);
    level = 0;
    assert.deepEqual(await ask(token('limit@example.test', 1)), [502, 'AI_PERMISSION_UNAVAILABLE']);
    assert.equal(provider, 0);
    level = 3;
    assert.equal((await ask(token('limit@example.test', 1)))[0], 200);
    assert.equal((await ask(token('limit@example.test', 2)))[0], 200);
    // Signing in again does not reset the count; other users have their own.
    assert.deepEqual(await ask(token('limit@example.test', 3)), [429, 'AI_DAILY_LIMIT']);
    assert.equal((await ask(token('other@example.test', 1)))[0], 200);
    assert.equal(provider, 3);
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
