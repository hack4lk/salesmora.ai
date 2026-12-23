import 'server-only';
import { authPool } from '../auth/auth';
import { database } from '../workspaces/store';
import { enabledPermissions } from '../authorization/permissions';
import { createAIProvider } from './provider';
import { invalidFlow, privateHeaders, type AIProvider } from './browser-flow';

let provider: AIProvider | undefined;
export function aiProvider() {
  if (process.env.AI_CONNECTIONS_OAUTH_ENABLED !== 'true') return;
  const url = process.env.BETTER_AUTH_URL,
    secret = process.env.BETTER_AUTH_SECRET;
  if (!url || !secret || !URL.canParse(url)) return;
  const base = new URL(url);
  if (
    base.protocol !== 'https:' ||
    base.username ||
    base.password ||
    base.pathname !== '/' ||
    base.search ||
    base.hash
  )
    return;
  return (provider ??= createAIProvider(database(), authPool, base.origin, secret, enabledPermissions));
}

export function mcpProvider() {
  if (process.env.AI_CONNECTIONS_MCP_ENABLED === 'true') return aiProvider();
}

// Bound streamed requests as well as requests with Content-Length before
// parsing any registration metadata, credentials or browser decisions.
async function boundedRequest(request: Request, resource: string) {
  // Next may build request.url from its internal listen address behind TLS
  // termination. Only use the configured public origin, after checking Host.
  const external = new URL(resource);
  const incoming = new URL(request.url);
  const host = request.headers.get('host');
  if (host ? host !== external.host : incoming.origin !== external.origin) throw Error('Invalid host');
  const url = external.origin + incoming.pathname + incoming.search;
  if (request.method !== 'POST' || !request.body)
    return new Request(url, { method: request.method, headers: request.headers, signal: request.signal });
  const limit = 16384;
  if (Number(request.headers.get('content-length')) > limit) return;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(limit);
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.byteLength > limit) {
        await reader.cancel();
        return;
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return new Request(url, {
    method: request.method,
    headers: request.headers,
    body: bytes.slice(0, size),
    signal: request.signal,
  });
}

const publicErrors = new Set([
  'invalid_request',
  'invalid_grant',
  'invalid_client',
  'unauthorized_client',
  'invalid_scope',
  'invalid_target',
  'unsupported_grant_type',
  'invalid_redirect_uri',
  'invalid_client_metadata',
  'temporarily_unavailable',
  'server_error',
]);
async function providerResponse(response: Response) {
  // Provider diagnostics may contain submitted values. Only return protocol
  // error codes and the headers needed by OAuth clients.
  const headers = new Headers(privateHeaders);
  if (!response.ok) {
    const status = response.status >= 400 ? response.status : 500;
    const body = await response.json().catch(() => null);
    const retry = response.headers.get('retry-after') ?? response.headers.get('x-retry-after');
    if (status === 429 && retry && /^\d+$/.test(retry)) {
      // PostgreSQL can return the provider's bigint timestamp as a string.
      // Its computed delay must never exceed the longest configured window.
      headers.set('Retry-After', String(Math.min(Number(retry), 60)));
    }
    const error =
      status === 429
        ? 'temporarily_unavailable'
        : status >= 500
          ? 'server_error'
          : publicErrors.has(body?.error)
            ? body.error
            : 'invalid_request';
    return Response.json({ error }, { status, headers });
  }
  headers.set('Content-Type', 'application/json');
  return new Response(response.body, { status: response.status, headers });
}

export function gated(
  handler: (provider: AIProvider, request: Request) => Promise<Response>,
  browser = false,
) {
  return async (request: Request) => {
    try {
      const current = aiProvider();
      if (!current) return new Response(null, { status: 404, headers: privateHeaders });
      const bounded = await boundedRequest(request, current.resource);
      if (!bounded)
        return Response.json({ error: 'invalid_request' }, { status: 413, headers: privateHeaders });
      const response = await handler(current, bounded);
      if (browser) return response;
      return await providerResponse(response);
    } catch {
      return invalidFlow();
    }
  };
}

export const metadata = gated(async (p) => Response.json(await p.metadata()));
export const resourceMetadata = gated(async (p) => Response.json(p.resourceMetadata));
export const jwks = gated((p) => p.jwks());
export const register = gated((p, r) => p.register(r));
export const token = gated((p, r) => p.token(r));
