import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { captureGmailTokenSecretsSchema } from '@salesmora/contracts/lead-capture/gmail-secrets';
import { captureIdSchema } from '@salesmora/contracts';
import { createCaptureGmailCipher, type CaptureGmailTokens } from './gmail-credentials';

type GrantPhase = 'exchange' | 'verification';
export class CaptureGmailProviderError extends Error {
  constructor(
    readonly kind: 'authorization' | 'temporary' | 'configuration' = 'temporary',
    readonly phase?: GrantPhase,
  ) { super('Gmail could not verify the connection. Try again or reconnect the account.'); }
}
type GoogleRequestError = {
  response?: { status?: number; data?: { error?: string } };
  code?: string;
  cause?: { code?: string; cause?: { code?: string } };
};
const transientVerificationStatuses = [408, 500, 502, 503, 504];
const transientVerificationCodes = ['TimeoutError', 'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET'];

function isTransientVerificationError(error: unknown) {
  const request = error as GoogleRequestError | null | undefined;
  const status = request?.response?.status;
  if (status !== undefined) return transientVerificationStatuses.includes(status);
  return transientVerificationCodes.includes(request?.code ?? request?.cause?.code ?? request?.cause?.cause?.code ?? '');
}
export type CaptureGmailConfiguration = {
  clientId: string; clientSecret: string; redirectUri: string; origin: string;
  environment: 'local' | 'staging' | 'production'; workspaces: string[] | null;
  cipher: ReturnType<typeof createCaptureGmailCipher>;
};
export function captureGmailGlobalScope(env: Record<string, string | undefined>) {
  const scope = env.CAPTURE_GMAIL_SCOPE ?? 'scoped';
  if (!['scoped', 'global'].includes(scope) || (scope === 'global' &&
    (env.CAPTURE_GMAIL_WORKSPACE_IDS?.trim() || env.CAPTURE_GMAIL_DELIVERY_SOURCES?.trim())))
    throw new CaptureGmailProviderError('configuration');
  return scope === 'global';
}
export function captureGmailWorkspaceAllowed(config: CaptureGmailConfiguration, workspaceId: string) {
  return captureIdSchema.safeParse(workspaceId).success && (config.workspaces === null || config.workspaces.includes(workspaceId));
}
export function captureGmailConfiguration(env: Record<string, string | undefined>): CaptureGmailConfiguration | null {
  if (env.CAPTURE_GMAIL_CONNECTIONS_ENABLED !== 'true') return null;
  try {
    const origin = new URL(env.BETTER_AUTH_URL ?? ''), redirect = new URL(env.CAPTURE_GMAIL_REDIRECT_URI ?? '');
    const environment = env.CAPTURE_GMAIL_ENVIRONMENT;
    if (!['local', 'staging', 'production'].includes(environment ?? '')) throw Error();
    const local = environment === 'local' && env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(origin.hostname);
    if (environment === 'local' && !local) throw Error();
    if (origin.username || origin.password || !['http:', 'https:'].includes(origin.protocol) || (!local && origin.protocol !== 'https:') || (!local && ['localhost', '127.0.0.1'].includes(origin.hostname))) throw Error();
    if (redirect.origin !== origin.origin || redirect.pathname !== '/api/lead-capture/gmail/oauth/callback' || redirect.username || redirect.password || redirect.search || redirect.hash) throw Error();
    const clientId = env.CAPTURE_GMAIL_CLIENT_ID ?? '', clientSecret = env.CAPTURE_GMAIL_CLIENT_SECRET ?? '';
    if (!/^[a-zA-Z0-9._-]+\.apps\.googleusercontent\.com$/.test(clientId) || !clientSecret.trim() || clientSecret.length > 4096) throw Error();
    const workspaces = captureGmailGlobalScope(env) ? null : [...new Set((env.CAPTURE_GMAIL_WORKSPACE_IDS ?? '').split(',').map(id => id.trim()).filter(Boolean))];
    if (workspaces && (!workspaces.length || workspaces.length > 100 || workspaces.some(id => !captureIdSchema.safeParse(id).success))) throw Error();
    return { clientId, clientSecret, redirectUri: redirect.href, origin: origin.origin, environment: environment as CaptureGmailConfiguration['environment'], workspaces, cipher: createCaptureGmailCipher(env) };
  } catch { throw new CaptureGmailProviderError('configuration'); }
}
export type VerifiedCaptureGmailGrant = { subject: string; email: string; tokens: Omit<CaptureGmailTokens, 'refreshToken'> & { refreshToken: string | null } };
export interface CaptureGmailProvider {
  authorizationUrl(state: string, verifier: string): string;
  exchange(code: string, verifier: string, state: string): Promise<VerifiedCaptureGmailGrant>;
  refresh(refreshToken: string): Promise<VerifiedCaptureGmailGrant>;
}
/** One client per operation. The library validates signatures/audience; no global credential cache. */
export function googleCaptureProvider(config: CaptureGmailConfiguration): CaptureGmailProvider {
  const client = () => {
    const oauth = new OAuth2Client({ clientId: config.clientId, clientSecret: config.clientSecret, redirectUri: config.redirectUri });
    // Native fetch rejects aborted requests without emitting an unhandled Node stream error.
    // Apply the transport policy after the SDK's per-method defaults.
    oauth.transporter.interceptors.request.add({ resolved: async options => ({
      ...options, fetchImplementation: globalThis.fetch, redirect: 'error',
      timeout: 10000, signal: AbortSignal.timeout(10000), retry: false, retryConfig: { retry: 0 }, maxRedirects: 0,
    }) });
    return oauth;
  };
  function failure(error: unknown, phase?: GrantPhase): never {
    const response = (error as GoogleRequestError | null | undefined)?.response;
    const kind = error instanceof CaptureGmailProviderError ? error.kind
      : response?.data?.error === 'invalid_grant' || [400, 401, 403].includes(response?.status ?? 0) ? 'authorization' : 'temporary';
    throw new CaptureGmailProviderError(kind, phase);
  }
  async function verified(oauth: OAuth2Client, accessToken: string, refreshToken: string | null, identity?: { sub?: string; email?: string; email_verified?: boolean }) {
    const info = await oauth.getTokenInfo(accessToken);
    if (info.aud !== config.clientId || !info.scopes.includes('https://www.googleapis.com/auth/gmail.readonly')) throw new CaptureGmailProviderError('authorization');
    oauth.setCredentials({ access_token: accessToken });
    const { data: user } = await oauth.request<{ sub: string; email: string; email_verified: boolean }>({ url: 'https://openidconnect.googleapis.com/v1/userinfo', method: 'GET' });
    const { data: profile } = await oauth.request<{ emailAddress: string }>({ url: 'https://gmail.googleapis.com/gmail/v1/users/me/profile', method: 'GET' });
    if (!user.sub || !user.email_verified || !user.email || user.email.toLowerCase() !== profile.emailAddress?.toLowerCase() || identity && (identity.sub !== user.sub || identity.email_verified !== true || identity.email?.toLowerCase() !== user.email.toLowerCase())) throw new CaptureGmailProviderError('authorization');
    // Validate scopes/types with a sentinel when Google legitimately omits a new refresh token.
    const parsed = captureGmailTokenSecretsSchema.parse({ refreshToken: refreshToken ?? 'omitted', accessToken, expiresAt: new Date(info.expiry_date).toISOString(), tokenType: 'Bearer', scopes: info.scopes });
    return { subject: user.sub, email: user.email, tokens: { ...parsed, refreshToken } };
  }
  return {
    authorizationUrl(state, verifier) {
      const url = new URL(client().generateAuthUrl({ access_type: 'offline', scope: ['openid', 'email', 'https://www.googleapis.com/auth/gmail.readonly'], prompt: 'consent select_account', include_granted_scopes: false, state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: CodeChallengeMethod.S256 }));
      url.searchParams.set('nonce', createHash('sha256').update(state).digest('hex')); return url.href;
    },
    async exchange(code, verifier, state) {
      const oauth = client();
      let phase: GrantPhase = 'exchange';
      try {
        const { tokens } = await oauth.getToken({ code, codeVerifier: verifier, redirect_uri: config.redirectUri });
        if (!tokens.access_token || !tokens.id_token) throw new CaptureGmailProviderError('authorization');
        const { access_token: accessToken, id_token: idToken } = tokens;
        const verifyGrant = async () => {
          const payload = (await oauth.verifyIdToken({ idToken, audience: config.clientId })).getPayload();
          if (!payload || payload.nonce !== createHash('sha256').update(state).digest('hex')) throw new CaptureGmailProviderError('authorization');
          return verified(oauth, accessToken, tokens.refresh_token ?? null, payload);
        };
        phase = 'verification';
        try {
          return await verifyGrant();
        } catch (error) {
          if (!isTransientVerificationError(error)) throw error;
          // Reuse the exchanged tokens for one retry. The authorization code is single-use.
          await delay(250);
          return await verifyGrant();
        }
      } catch (error) { return failure(error, phase); }
    },
    async refresh(refreshToken) {
      try {
        const oauth = client(); oauth.setCredentials({ refresh_token: refreshToken });
        const { credentials } = await oauth.refreshAccessToken();
        if (!credentials.access_token) throw new CaptureGmailProviderError('authorization');
        return await verified(oauth, credentials.access_token, credentials.refresh_token ?? refreshToken);
      } catch (error) { if (error instanceof CaptureGmailProviderError) throw error; return failure(error); }
    },
  };
}
