import type { AIApplication } from '@salesmora/contracts';

// A client name, user agent or public client ID cannot establish application
// identity. Hosted callbacks use exact HTTPS destinations. Loopback only
// identifies a candidate for the separate user-confirmed Codex flow.
export function aiApplicationForRedirect(redirect: string): AIApplication | undefined {
  if (redirect === 'https://claude.ai/api/mcp/auth_callback') return 'claude';
  if (redirect === 'https://chatgpt.com/connector_platform_oauth_redirect') return 'chatgpt';
  const local = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/callback(?:\/[A-Za-z0-9_-]{1,128})?$/.exec(redirect);
  if (local && Number(local[1]) <= 65535) return 'codex';
  return undefined;
}

export function aiAuthorizationRequest(query: URLSearchParams, resource: string) {
  if ([...query.keys()].some((key) => key !== 'ba_param' && query.getAll(key).length !== 1)) return;
  const clientId = query.get('client_id');
  const redirect = query.get('redirect_uri');
  if (
    !clientId ||
    !redirect ||
    !query.get('state') ||
    query.get('resource') !== resource ||
    query.get('response_type') !== 'code' ||
    query.get('code_challenge_method') !== 'S256' ||
    !/^[A-Za-z0-9_-]{43}$/.test(query.get('code_challenge') ?? '')
  )
    return;
  const application = aiApplicationForRedirect(redirect);
  if (!application) return;
  return { clientId, redirect, application };
}
