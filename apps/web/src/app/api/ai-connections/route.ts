import { NextResponse } from 'next/server';
import { aiConnectionChangeSchema, aiConnectionsQuerySchema } from '@salesmora/contracts';
import { AuthorizationAccessError, changeAIConnection, listAIConnections } from '@salesmora/data';
import { getSession } from '../../../server/auth/session';
import { database } from '../../../server/workspaces/store';
import { isWorkspaceSuspended, workspaceSuspendedResponse } from '../../../server/http/suspension';

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
  });
}

async function withSession(request: Request, run: (userId: string) => Promise<Response>) {
  if (request.headers.has('authorization')) return reply({ error: 'Use a SalesMora web session.' }, 401);
  try {
    const session = await getSession();
    if (!session) return reply({ error: 'Sign in to manage AI connections.' }, 401);
    return await run(session.user.id);
  } catch (error) {
    if (isWorkspaceSuspended(error)) return workspaceSuspendedResponse();
    if (error instanceof AuthorizationAccessError)
      return reply({ error: 'AI connection or workspace unavailable.' }, 404);
    return reply({ error: 'AI connections are unavailable. Try again.' }, 500);
  }
}

export function GET(request: Request) {
  return withSession(request, async (userId) => {
    const query = new URL(request.url).searchParams;
    const parsed = aiConnectionsQuerySchema.safeParse(Object.fromEntries(query));
    if (!parsed.success || query.size !== 1) return reply({ error: 'Invalid workspace.' }, 400);
    return reply(await listAIConnections(database(), { workspaceId: parsed.data.workspace, userId }));
  });
}

export async function POST(request: Request) {
  const origin = process.env.BETTER_AUTH_URL;
  if (!origin || request.headers.get('origin') !== new URL(origin).origin)
    return reply({ error: 'Invalid origin.' }, 403);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
    return reply({ error: 'Expected JSON.' }, 415);
  return withSession(request, async (userId) => {
    const reader = request.body?.getReader();
    if (!reader) return reply({ error: 'Missing request.' }, 400);
    const body = new Uint8Array(2048);
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (size + value.length > body.length) {
          await reader.cancel();
          return reply({ error: 'Request too large.' }, 413);
        }
        body.set(value, size);
        size += value.length;
      }
    } finally {
      reader.releaseLock();
    }
    let input: unknown;
    try {
      input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body.subarray(0, size)));
    } catch {
      return reply({ error: 'Invalid JSON.' }, 400);
    }
    const parsed = aiConnectionChangeSchema.safeParse(input);
    if (!parsed.success) return reply({ error: 'Invalid AI connection change.' }, 400);
    await changeAIConnection(database(), { workspaceId: parsed.data.workspaceId, userId }, parsed.data);
    return reply({ ok: true });
  });
}
