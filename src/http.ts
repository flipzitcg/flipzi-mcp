import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Budget } from './budget.js';
import { FlipziClient, VERSION } from './client.js';
import { createMcpServer } from './server.js';

// Hosted Streamable HTTP endpoint (mcp.flipzi.io/mcp). Stateless: every POST builds a fresh client
// and MCP server around the key in that request, answers, and drops both. The key is never stored,
// cached or logged; the log line below has method, path, status and time only.
// No per-process unit budget here: requests share no state, so the Data API quota is the limit.

export interface HttpOptions {
  host: string;
  port: number;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
}

const MAX_BODY = 1024 * 1024; // a 750-id bulk call is ~30 KB
const KEY_RE = /^[\x21-\x7e]{1,200}$/;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, X-API-Key, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id',
  'Access-Control-Max-Age': '86400',
};

/** Authorization: Bearer <key>, else X-API-Key. Anything malformed counts as no key. */
export function keyFrom(req: IncomingMessage): string | undefined {
  const auth = req.headers.authorization;
  const bearer = typeof auth === 'string' ? /^Bearer\s+(\S+)\s*$/i.exec(auth)?.[1] : undefined;
  const raw = bearer ?? (typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : undefined);
  return raw && KEY_RE.test(raw) ? raw : undefined;
}

function json(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'application/json', ...CORS, ...extra });
  res.end(JSON.stringify(body));
}
const rpcError = (code: number, message: string) => ({ jsonrpc: '2.0', error: { code, message }, id: null });

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('parse'), { status: 400 });
  }
}

export function createHttpHandler(o: Omit<HttpOptions, 'host' | 'port'>) {
  const log = o.log ?? ((l: string) => console.log(l));
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const t0 = Date.now();
    const path = (req.url ?? '/').split('?')[0];
    res.on('finish', () => log(`${req.method} ${path} ${res.statusCode} ${Date.now() - t0}ms`));
    try {
      if (path === '/healthz') return json(res, 200, { ok: true, version: VERSION });
      if (path !== '/mcp') return json(res, 404, { error: 'not found', endpoint: '/mcp' });
      if (req.method === 'OPTIONS') { res.writeHead(204, CORS); res.end(); return; }
      // Stateless server: no session to resume (GET stream) or end (DELETE).
      if (req.method !== 'POST') return json(res, 405, rpcError(-32000, 'Method not allowed: this server is stateless, use POST.'), { Allow: 'POST, OPTIONS' });

      let body: unknown;
      try {
        body = await readBody(req);
      } catch (e: any) {
        return json(res, e.status ?? 400, rpcError(-32700, e.status === 413 ? 'Request body too large' : 'Parse error'));
      }
      const client = new FlipziClient({
        apiKey: keyFrom(req), baseUrl: o.baseUrl, budget: new Budget(0), tagClient: true, remote: true, fetchImpl: o.fetchImpl,
      });
      const server = createMcpServer(client);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => { void transport.close(); void server.close(); });
      for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (e: any) {
      // The message only: a stack could carry request data.
      log(`error ${path}: ${e?.message ?? e}`);
      if (!res.headersSent) json(res, 500, rpcError(-32603, 'Internal error'));
      else res.end();
    }
  };
}

export async function startHttp(o: HttpOptions): Promise<Server> {
  const http = createServer(createHttpHandler(o));
  http.requestTimeout = 60_000;
  http.headersTimeout = 15_000;
  await new Promise<void>((resolve) => http.listen(o.port, o.host, resolve));
  const addr = http.address();
  const port = typeof addr === 'object' && addr ? addr.port : o.port;
  (o.log ?? console.log)(`flipzi-mcp ${VERSION} listening on http://${o.host}:${port}/mcp`);
  return http;
}
