// Live check of the hosted transport: tools/list and a price lookup over Streamable HTTP.
// Local server (started here, on a free port):  FLIPZI_API_KEY=fz_live_... npm run smoke:http
// Deployed server:  FLIPZI_MCP_URL=https://mcp.flipzi.io/mcp FLIPZI_API_KEY=fz_live_... node scripts/smoke-http.mjs
// Spends 3 units (search, card, price; flipzi_account is free). The key goes in the Authorization header only.
import { spawn } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const key = process.env.FLIPZI_API_KEY;
if (!key) { console.error('Set FLIPZI_API_KEY (a sandbox key is enough) to run the HTTP smoke test.'); process.exit(2); }

let child;
let url = process.env.FLIPZI_MCP_URL;
if (!url) {
  // The server gets no key in its env: it must use the one in each request.
  const env = { ...process.env, FLIPZI_MCP_PORT: '0' };
  delete env.FLIPZI_API_KEY;
  child = spawn(process.execPath, ['dist/src/index.js', '--http'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  url = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => { out += d; const m = /listening on (http:\S+)/.exec(out); if (m) resolve(m[1]); });
    child.once('exit', (c) => reject(new Error(`server exited ${c}: ${out}`)));
  });
}
const health = await fetch(new URL('/healthz', url));
console.log(`healthz ${health.status} ${await health.text()}`);

let bad = 0;
const client = new Client({ name: 'smoke-http', version: '0' });
try {
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${key}` } } }));
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = r.content[0].text;
    console.log(`${r.isError ? 'REFUSED' : 'OK     '} ${name} ${JSON.stringify(args)}\n        ${text.split('\n')[0].slice(0, 160)}`);
    if (r.isError) bad++;
    return text;
  };
  const tools = (await client.listTools()).tools;
  console.log(`${url}: ${tools.length} tools: ${tools.map((t) => t.name).join(', ')}`);
  if (tools.length < 18) bad++;
  const acct = JSON.parse(await call('flipzi_account'));
  console.log(`plan=${acct.plan} remaining=${acct.units_remaining}`);
  const search = await call('flipzi_search_cards', { q: 'umbreon', game: 'pokemon', page_size: 3 });
  const id = JSON.parse(search.split('\n')[0]).data[0].id;
  await call('flipzi_get_card', { card_id: id });
  await call('flipzi_get_price', { card_id: id });
} catch (e) {
  console.error(`FAILED: ${e?.message ?? e}`);
  bad++;
} finally {
  await client.close().catch(() => {});
  child?.kill('SIGTERM');
}
console.log(bad ? `FAILED (${bad})` : 'HTTP SMOKE PASSED');
process.exit(bad ? 1 : 0);
