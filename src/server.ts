import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { FlipziClient, VERSION } from './client.js';
import { buildTools } from './tools.js';

// One MCP server over one FlipziClient. stdio builds it once per process; HTTP builds it per request,
// because the key arrives with each request and must not outlive it.
export function createMcpServer(client: FlipziClient): McpServer {
  const server = new McpServer({ name: 'flipzi', version: VERSION });
  for (const t of buildTools(client)) {
    server.registerTool(
      t.name,
      { title: t.title, description: t.description, inputSchema: t.shape, annotations: { readOnlyHint: true, openWorldHint: true, idempotentHint: true } },
      async (args: any) => {
        const out = await t.run(args);
        return { content: [{ type: 'text' as const, text: out.text }], isError: out.isError ?? false };
      },
    );
  }
  return server;
}
