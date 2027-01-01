import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';

// Raw requests: fetch would forbid Host and Origin, and would tidy the path.
const send = (port, path, headers = {}, method = 'GET', body) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
    let text = '';
    res.on('data', (chunk) => { text += chunk; }).on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
  });
  req.on('error', reject).end(body);
});

test('the local server is no open proxy and survives a broken address', async (t) => {
  const seen = [];
  const backend = http.createServer((req, res) => {
    seen.push(req.url);
    res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'a=1', 'Access-Control-Allow-Origin': '*' }).end('<script>1</script>');
  }).listen(0, '127.0.0.1');
  await once(backend, 'listening');
  const internal = `http://127.0.0.1:${backend.address().port}`;
  const spare = http.createServer().listen(0, '127.0.0.1');
  await once(spare, 'listening');
  const port = spare.address().port;
  await new Promise((done) => spare.close(done));
  const server = spawn(process.execPath, ['server/serve.cjs', '--port', String(port)], {
    stdio: 'ignore', env: { ...process.env, AKUN_ALLOWED_BACKENDS: 'https://dev.example', AKUN_AI_ENABLED: 'true' },
  });
  t.after(() => { server.kill(); backend.close(); });
  for (let i = 0; i < 50; i++) { try { await send(port, '/__ping'); break; } catch { await wait(100); } }

  const Host = `127.0.0.1:${port}`;
  const own = { Host, Origin: `http://${Host}` };
  // Another website open in the same browser.
  for (const method of ['GET', 'OPTIONS']) {
    const foreign = await send(port, '/__akun/x', { Host, Origin: 'https://evil.example', 'x-akun-target': internal }, method);
    assert.equal(foreign.status, 403);
    assert.equal(foreign.headers['access-control-allow-origin'], undefined);
  }
  // Addresses outside the list, for the API, MCP and the old chat.
  for (const target of ['http://169.254.169.254', 'http://192.168.1.1', 'https://evil.example', 'https://dev.example.evil.example']) {
    assert.equal((await send(port, '/__akun/x', { ...own, 'x-akun-target': target })).status, 403, target);
    assert.equal((await send(port, '/__akun/ai/mcp', { ...own, 'x-akun-target': target }, 'POST', '{}')).status, 403, target);
    const chat = await send(port, '/__akun/ai/chat', own, 'POST', JSON.stringify({ target, token: 't', question: 'Halo' }));
    assert.equal(chat.status, 403, target);
  }
  // A domain pointed at this computer must not reach its local services.
  assert.equal((await send(port, '/__akun/x', { Host: 'rebind.example', 'x-akun-target': internal })).status, 403);
  assert.deepEqual(seen, []);

  const allowed = await send(port, '/__akun/api/v1/item', { ...own, 'x-akun-target': internal });
  assert.equal(allowed.status, 200);
  assert.deepEqual(seen, ['/api/v1/item']);
  assert.match(allowed.headers['content-security-policy'], /sandbox/);
  assert.equal(allowed.headers['x-content-type-options'], 'nosniff');
  assert.equal(allowed.headers['set-cookie'], undefined);
  assert.equal(allowed.headers['access-control-allow-origin'], undefined);

  const config = JSON.parse((await send(port, '/__akun/ai/config', own)).text);
  assert.deepEqual(Object.keys(config).sort(), ['active', 'enabled', 'vision']);

  for (const path of ['/%E0%A4%A', '/%00', '/..%2f..%2fpackage.json']) assert.ok((await send(port, path)).status >= 400, path);
  assert.equal((await send(port, '/__ping')).status, 200);
  if (existsSync('dist/index.html')) {
    const page = await send(port, '/');
    const nonce = page.headers['content-security-policy'].match(/'nonce-([\w-]+)'/)[1];
    assert.ok(page.text.includes(`<script nonce="${nonce}"`));
    assert.equal(page.headers['x-frame-options'], 'DENY');
  }
});
