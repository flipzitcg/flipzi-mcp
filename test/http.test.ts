import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer, IncomingHttpHeaders, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { VERSION } from '../src/client.js';
import { createHttpHandler, keyFrom } from '../src/http.js';

const KEY = 'fz_live_SECRETSECRETSECRETSECRET';
const ID = '01a10d77-b8c4-7ddf-afdd-5f80f642f266';

// A stand-in for data.flipzi.io that records what the MCP server sent it.
async function fakeApi(): Promise<{ url: string; seen: IncomingHttpHeaders[]; close: () => void }> {
  const seen: IncomingHttpHeaders[] = [];
  const s = createServer((req, res) => {
    seen.push(req.headers);
    res.setHeader('content-type', 'application/json');
    if (req.headers['x-api-key'] !== KEY) {
      res.statusCode = 401;
      return res.end(JSON.stringify({ error: { code: 'API_KEY_INVALID', message: 'Invalid API key', request_id: 'rid-x' } }));
    }
    res.setHeader('x-quota-remaining', '480');
    res.end(JSON.stringify({ data: { card_id: ID, price: 1234, currency: 'EUR', path: req.url } }));
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, seen, close: () => s.close() };
}

async function mcpServer(baseUrl: string, logs: string[]): Promise<{ url: URL; server: Server }> {
  const server = createServer(createHttpHandler({ baseUrl, log: (l) => logs.push(l) }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { url: new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`), server };
}

async function connect(url: URL, headers: Record<string, string> = {}): Promise<Client> {
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }));
  return client;
}

test('keyFrom reads Bearer first, then X-API-Key, and drops malformed values', () => {
  const req = (h: Record<string, string>) => ({ headers: h }) as any;
  assert.equal(keyFrom(req({ authorization: `Bearer ${KEY}` })), KEY);
  assert.equal(keyFrom(req({ authorization: `bearer  ${KEY} ` })), KEY);
  assert.equal(keyFrom(req({ 'x-api-key': ` ${KEY} ` })), KEY);
  assert.equal(keyFrom(req({ authorization: `Bearer ${KEY}`, 'x-api-key': 'other' })), KEY);
  assert.equal(keyFrom(req({ authorization: `Basic abc` })), undefined);
  assert.equal(keyFrom(req({ authorization: 'Bearer a b' })), undefined);
  assert.equal(keyFrom(req({ 'x-api-key': 'x'.repeat(201) })), undefined);
  assert.equal(keyFrom(req({})), undefined);
});

for (const [how, headers] of [['Bearer', { Authorization: `Bearer ${KEY}` }], ['X-API-Key', { 'X-API-Key': KEY }]] as const) {
  test(`HTTP: lists every tool and passes a ${how} key through per request`, async () => {
    const api = await fakeApi();
    const logs: string[] = [];
    const { url, server } = await mcpServer(api.url, logs);
    const client = await connect(url, headers);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 27);
    assert.ok(tools.every((t) => t.annotations?.readOnlyHint === true && t.name.startsWith('flipzi_')));
    const r: any = await client.callTool({ name: 'flipzi_get_price', arguments: { card_id: ID } });
    assert.equal(r.isError, false);
    assert.match(r.content[0].text, /"price":1234/);
    assert.match(r.content[0].text, /monthly_units_remaining_before_this_call":480/);
    assert.doesNotMatch(r.content[0].text, /mcp_session_units_used/); // no per-process budget when hosted
    const h = api.seen.at(-1)!;
    assert.equal(h['x-api-key'], KEY);
    assert.equal(h['x-flipzi-client'], `mcp-remote/${VERSION}`);
    assert.ok(String(api.seen.at(-1)!['user-agent']).startsWith('flipzi-mcp/'));
    await client.close();
    server.close(); api.close();
    assert.ok(logs.some((l) => /^POST \/mcp 200 \d+ms$/.test(l)));
    assert.ok(logs.every((l) => !l.includes(KEY)), 'the key never reaches the log');
  });
}

test('HTTP: no key still lists tools, and a call explains the header without calling the API', async () => {
  const api = await fakeApi();
  const { url, server } = await mcpServer(api.url, []);
  const client = await connect(url);
  assert.equal((await client.listTools()).tools.length, 27);
  const r: any = await client.callTool({ name: 'flipzi_search_cards', arguments: { q: 'umbreon' } });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /No Flipzi API key was sent/);
  assert.match(r.content[0].text, /Authorization: Bearer/);
  assert.doesNotMatch(r.content[0].text, /FLIPZI_API_KEY/);
  assert.equal(api.seen.length, 0);
  await client.close();
  server.close(); api.close();
});

test('HTTP: a rejected key points at the header, and keys do not leak between requests', async () => {
  const api = await fakeApi();
  const { url, server } = await mcpServer(api.url, []);
  const bad = await connect(url, { Authorization: 'Bearer fz_live_WRONG' });
  const good = await connect(url, { Authorization: `Bearer ${KEY}` });
  const r1: any = await bad.callTool({ name: 'flipzi_get_card', arguments: { card_id: ID } });
  const r2: any = await good.callTool({ name: 'flipzi_get_card', arguments: { card_id: ID } });
  const r3: any = await bad.callTool({ name: 'flipzi_get_card', arguments: { card_id: ID } });
  assert.equal(r1.isError, true);
  assert.match(r1.content[0].text, /Authorization: Bearer header/);
  assert.equal(r2.isError, false);
  assert.equal(r3.isError, true);
  assert.deepEqual(api.seen.map((h) => h['x-api-key']), ['fz_live_WRONG', KEY, 'fz_live_WRONG']);
  await bad.close(); await good.close();
  server.close(); api.close();
});

test('HTTP: /healthz, 404, stateless GET/DELETE, CORS preflight, bad JSON and oversize bodies', async () => {
  const { url, server } = await mcpServer('http://127.0.0.1:9', []);
  const base = url.origin;
  const health = await fetch(`${base}/healthz`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, version: VERSION });
  assert.equal((await fetch(`${base}/nope`)).status, 404);
  assert.equal((await fetch(url, { headers: { Accept: 'text/event-stream' } })).status, 405);
  assert.equal((await fetch(url, { method: 'DELETE' })).status, 405);
  const pre = await fetch(url, { method: 'OPTIONS' });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-headers') ?? '', /Authorization/);
  const hdr = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
  assert.equal((await fetch(url, { method: 'POST', headers: hdr, body: '{nope' })).status, 400);
  assert.equal((await fetch(url, { method: 'POST', headers: hdr, body: 'x'.repeat(1024 * 1024 + 1) })).status, 413);
  server.close();
});

test('real process: `flipzi-mcp --http` serves tools over Streamable HTTP', async () => {
  const api = await fakeApi();
  const child = spawn(process.execPath, ['dist/src/index.js', '--http'], {
    env: { ...process.env, FLIPZI_MCP_PORT: '0', FLIPZI_API_BASE: api.url, FLIPZI_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    const url = await new Promise<URL>((resolve, reject) => {
      let out = '';
      child.stdout!.on('data', (d) => {
        out += d;
        const m = /listening on (http:\S+)/.exec(out);
        if (m) resolve(new URL(m[1]));
      });
      child.once('exit', (c) => reject(new Error(`exited ${c}: ${out}`)));
    });
    const client = await connect(url, { Authorization: `Bearer ${KEY}` });
    assert.equal((await client.listTools()).tools.length, 27);
    const r: any = await client.callTool({ name: 'flipzi_get_price', arguments: { card_id: ID } });
    assert.equal(r.isError, false);
    assert.equal(api.seen.at(-1)!['x-api-key'], KEY);
    await client.close();
  } finally {
    child.kill('SIGTERM');
    api.close();
  }
});
