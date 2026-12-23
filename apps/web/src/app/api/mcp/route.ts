import { mcpProvider } from '../../../server/ai-connections/runtime';
import { createMcpHandler } from '../../../server/ai-connections/mcp';
import { database } from '../../../server/workspaces/store';
import { enabledPermissions } from '../../../server/authorization/permissions';

let handler: ReturnType<typeof createMcpHandler> | undefined;
async function serve(request: Request) {
  try {
    const provider = mcpProvider();
    if (!provider) return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    handler ??= createMcpHandler(database(), provider, enabledPermissions);
    return await handler(request);
  } catch {
    return new Response(null, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
export { serve as GET, serve as POST, serve as DELETE };
