// Imports and handler shape follow Cloudflare's stateless remote MCP guide (Agents SDK v0.20+, MCP SDK v2),
// checked against the installed packages' types on 2026-12-09. Pass the factory to createMcpHandler,
// never an instance, and never export the handler itself as the default export.
import { McpServer } from '@modelcontextprotocol/server';
import { createMcpHandler } from 'agents/mcp/server';
import { z } from 'zod';
import dataset from './dataset.generated.json';
import type { Dataset } from './dataset.ts';
import { runTool, tools } from './tools.ts';

const data = dataset as unknown as Dataset;

function createServer() {
  const server = new McpServer({ name: 'endpointbaseline', version: '0.0.1' });
  for (const { name, description, input } of tools) {
    server.registerTool(name, { description, inputSchema: z.object(input) }, async (args: unknown) => {
      const { text, isError } = runTool(data, name, args);
      return { content: [{ type: 'text' as const, text }], isError };
    });
  }
  return server;
}

const handler = createMcpHandler(createServer);

export default {
  async fetch(request: Request, env: unknown, ctx: Parameters<typeof handler>[2]): Promise<Response> {
    if (new URL(request.url).pathname === '/') {
      return new Response(
        'EndpointBaseline MCP server. Connect an MCP client to /mcp. Data and site: https://endpointbaseline.com\n',
        { headers: { 'content-type': 'text/plain; charset=utf-8' } },
      );
    }
    return handler(request, env, ctx);
  },
};
