#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { budgetFromEnv } from './budget.js';
import { FlipziClient, VERSION } from './client.js';
import { createMcpServer } from './server.js';

if (process.argv.includes('--http')) {
  // Streamable HTTP (the hosted mcp.flipzi.io). Each caller brings their key per request.
  const { startHttp } = await import('./http.js');
  const http = await startHttp({
    host: process.env.FLIPZI_MCP_HOST || '127.0.0.1',
    port: Number(process.env.FLIPZI_MCP_PORT || 8787),
    baseUrl: process.env.FLIPZI_API_BASE,
  });
  const stop = () => http.close(() => process.exit(0));
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
} else {
  const key = process.env.FLIPZI_API_KEY?.trim();
  const client = new FlipziClient({
    apiKey: key || undefined,
    baseUrl: process.env.FLIPZI_API_BASE,
    budget: budgetFromEnv(process.env),
    tagClient: process.env.FLIPZI_MCP_NO_CLIENT_TAG !== '1',
  });
  // stdout is the protocol channel: diagnostics go to stderr only, and never include the key.
  console.error(`flipzi-mcp ${VERSION} ready (${key ? 'key set' : 'NO KEY: tools will explain how to get one'})`);
  await createMcpServer(client).connect(new StdioServerTransport());
}
