import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import { betterAuth } from 'better-auth';
import { jwt } from 'better-auth/plugins';
import { APIError } from 'better-auth/api';
import {
  oauthProvider,
  verifyOAuthQueryParams,
  type OAuthOptions,
  type Scope,
} from '@better-auth/oauth-provider';
import {
  aiConsentDecisionSchema, aiCustomerManagementGrantsSchema, aiCustomerManagementPermissions,
  aiModuleGrantKeys, aiModuleGrantsSchema, intersectAIModuleGrants, intersectAICustomerManagementGrants,
  type AIConsentGrants, type AICustomerManagementGrants, type AIModuleGrants, type AIConsentDecision, type PermissionId,
} from '@salesmora/contracts';
import { aiConnectionGrants } from '@salesmora/domain';
import {
  admitAIConnection,
  AuthorizationAccessError,
  PlanCapacityError,
  withWorkspaceAuthorization,
  type createAuthPool,
  type Knex,
} from '@salesmora/data';
import { readLegalGateStatus } from '@salesmora/data/legal-gate';
import { aiApplicationForRedirect, aiAuthorizationRequest } from './clients';

type Selection = { workspaceId: string; userId: string; sessionId: string; query: string };
type PreparedConsent = { referenceId: string; customerGrants: AICustomerManagementGrants; moduleGrants: AIModuleGrants };

const invalid = () =>
  new APIError('BAD_REQUEST', { error: 'invalid_grant', error_description: 'Reconnect through SalesMora.' });
const failure = () =>
  Response.json({ error: 'invalid_request' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });

// Only the signed consent and token handlers below may establish this context.
// No selection is stored on a shared session, even for concurrent browser tabs.
export function createAIProvider(
  db: Knex,
  pool: ReturnType<typeof createAuthPool>,
  origin: string,
  secret: string,
  permissions: readonly PermissionId[],
) {
  if (new URL(origin).origin !== origin || !origin.startsWith('https://'))
    throw Error('Expected HTTPS SalesMora origin.');
  const resource = new URL('/api/mcp', origin).href;
  const selection = new AsyncLocalStorage<Selection & {
    approved: AIConsentGrants;
    prepared?: PreparedConsent;
  }>();
  const exchange = new AsyncLocalStorage<Knex.Transaction>();
  const options = {
    loginPage: '/ai-connections/login',
    consentPage: '/ai-connections/consent',
    resources: [resource],
    scopes: ['offline_access'],
    grantTypes: ['authorization_code', 'refresh_token'],
    accessTokenExpiresIn: 900,
    codeExpiresIn: 300,
    refreshTokenReuseInterval: 0,
    storeClientSecret: 'hashed',
    storeTokens: 'hashed',
    // The private handler is never mounted. Only register() below may send a
    // normalized, callback-restricted registration request to the provider.
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    clientRegistrationDefaultResources: [resource],
    clientRegistrationDefaultScopes: ['offline_access'],
    clientRegistrationRequirePKCE: true,
    postLogin: {
      page: '/ai-connections/consent',
      shouldRedirect: () => false,
      async consentReferenceId({ user, session }) {
        const selected = selection.getStore();
        if (!selected || user.id !== selected.userId || session.id !== selected.sessionId) throw invalid();
        const query = new URLSearchParams(selected.query);
        const input = aiAuthorizationRequest(query, resource);
        if (!input || query.get('ba_pl') !== session.id) throw invalid();
        const identity = { workspaceId: selected.workspaceId, userId: user.id };
        try {
          const prepared = await db.transaction(async (trx) => {
            const result = await admitAIConnection(trx, identity, input.application, { kind: 'prepare' });
            return withWorkspaceAuthorization(trx, identity, permissions, false, async (_trx, context) => {
              const current = aiConnectionGrants(context);
              return {
                referenceId: result.id,
                customerGrants: intersectAICustomerManagementGrants(current, selected.approved.customerGrants ?? {}),
                moduleGrants: intersectAIModuleGrants(current, selected.approved.moduleGrants ?? {}),
              };
            });
          });
          selected.prepared = prepared;
          return prepared.referenceId;
        } catch (error) {
          if (error instanceof AuthorizationAccessError || error instanceof PlanCapacityError)
            throw invalid();
          throw error;
        }
      },
    },
    extensions: [
      {
        claims: {
          async accessToken({ user, referenceId, client, resources, scopes, grantType }) {
            const trx = exchange.getStore();
            const redirects = client.redirectUris;
            const application = redirects?.length === 1 && aiApplicationForRedirect(redirects[0]);
            if (
              !trx ||
              !user ||
              !referenceId ||
              !application ||
              (application === 'codex' &&
                (client.applicationType !== 'native' || client.tokenEndpointAuthMethod !== 'none')) ||
              client.disabled ||
              client.skipConsent ||
              resources?.length !== 1 ||
              resources[0] !== resource ||
              scopes.length !== 1 ||
              scopes[0] !== 'offline_access' ||
              (grantType !== 'authorization_code' && grantType !== 'refresh_token')
            )
              throw invalid();
            // Resolve the workspace from the provider's reference, never token-request input.
            const connection = await trx('aiConnections')
              .where({ id: referenceId, userId: user.id, application })
              .first('workspaceId');
            if (!connection) throw invalid();
            const identity = { workspaceId: connection.workspaceId, userId: user.id };
            try {
              await admitAIConnection(trx, identity, application, {
                kind: grantType === 'authorization_code' ? 'exchange' : 'renew',
                connectionId: referenceId,
              });
              const legal = await readLegalGateStatus(trx, user.id);
              if (legal.enabled && !legal.accepted) throw invalid();
              return await withWorkspaceAuthorization(
                trx,
                identity,
                permissions,
                false,
                async (_, context) => {
                  const grants = aiConnectionGrants(context);
                  if (!grants['leads.read']) throw invalid();
                  // Refresh may narrow consent, but legacy approvals and promotions cannot expand it.
                  const consent = await trx('oauthConsent').where({ referenceId, userId: user.id, clientId: client.clientId })
                    .first('salesmoraCustomerGrants', 'salesmoraModuleGrants');
                  const approved = aiCustomerManagementGrantsSchema.safeParse(consent?.salesmoraCustomerGrants);
                  const customerGrants = intersectAICustomerManagementGrants(grants, approved.data ?? {});
                  const acceptedModules = aiModuleGrantsSchema.safeParse(consent?.salesmoraModuleGrants);
                  const moduleGrants = intersectAIModuleGrants(grants, acceptedModules.data ?? {});
                  for (const permission of aiCustomerManagementPermissions) delete grants[permission];
                  for (const key of aiModuleGrantKeys) delete grants[key];
                  Object.assign(grants, customerGrants, moduleGrants);
                  return { workspace: identity.workspaceId, connection: referenceId, application, grants };
                },
              );
            } catch (error) {
              if (error instanceof AuthorizationAccessError || error instanceof PlanCapacityError)
                throw invalid();
              throw error;
            }
          },
        },
      },
    ],
  } satisfies OAuthOptions<Scope[]>;

  // Reuse SalesMora's existing session cookies and account tables without
  // exposing OAuth administration, generic token minting or extra login routes.
  const auth = betterAuth({
    baseURL: origin,
    secret,
    database: pool,
    trustedOrigins: [origin],
    user: {
      modelName: 'users',
      additionalFields: {
        termsVersion: { type: 'string', input: false, returned: false, required: true },
        termsAcceptedAt: { type: 'date', input: false, returned: false, required: true },
      },
    },
    session: { modelName: 'sessions', cookieCache: { enabled: false } },
    account: { modelName: 'accounts' },
    verification: { modelName: 'verifications', storeIdentifier: 'hashed' },
    rateLimit: { enabled: true, storage: 'database', modelName: 'rateLimits' },
    advanced: { ipAddress: { ipAddressHeaders: [] } },
    logger: { disabled: true },
    plugins: [jwt({ jwt: { issuer: origin } }), oauthProvider(options)],
  });

  const { handler } = auth;

  async function metadata() {
    // Only advertise endpoints this adapter actually serves.
    const config = await auth.api.getOAuthServerConfig();
    return {
      issuer: config.issuer,
      authorization_endpoint: config.authorization_endpoint,
      token_endpoint: config.token_endpoint,
      registration_endpoint: config.registration_endpoint,
      jwks_uri: origin + '/api/auth/jwks',
      response_types_supported: ['code'],
      grant_types_supported: options.grantTypes,
      code_challenge_methods_supported: ['S256'],
      scopes_supported: options.scopes,
      token_endpoint_auth_methods_supported: ['none', 'client_secret_basic', 'client_secret_post'],
      authorization_response_iss_parameter_supported: config.authorization_response_iss_parameter_supported,
    };
  }

  async function register(request: Request) {
    if (
      request.method !== 'POST' ||
      request.headers.get('content-type')?.split(';')[0] !== 'application/json'
    )
      return failure();
    const input = await request.json().catch(() => null);
    const redirect =
      Array.isArray(input?.redirect_uris) && input.redirect_uris.length === 1 && input.redirect_uris[0];
    const application = typeof redirect === 'string' && aiApplicationForRedirect(redirect);
    const method = input?.token_endpoint_auth_method ?? 'client_secret_basic';
    if (
      !application ||
      (application === 'codex' && (input.application_type !== 'native' || method !== 'none')) ||
      !['none', 'client_secret_basic', 'client_secret_post'].includes(method) ||
      (input.scope && input.scope !== 'offline_access')
    )
      return failure();
    return handler(
      new Request(origin + '/api/auth/oauth2/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          application_type: application === 'codex' ? 'native' : 'web',
          client_name: application,
          redirect_uris: [redirect],
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          token_endpoint_auth_method: method,
          scope: 'offline_access',
        }),
      }),
    );
  }

  async function authorize(request: Request) {
    const url = new URL(request.url);
    const params = url.searchParams;
    if (
      url.origin !== origin ||
      url.pathname !== '/api/auth/oauth2/authorize' ||
      request.method !== 'GET' ||
      !aiAuthorizationRequest(params, resource) ||
      (params.has('prompt') && params.get('prompt') !== 'consent') ||
      (params.has('scope') && params.get('scope') !== 'offline_access')
    )
      return failure();
    // Always show SalesMora consent, even for an existing device.
    params.set('prompt', 'consent');
    params.set('scope', 'offline_access');
    return handler(new Request(url, { headers: request.headers }));
  }

  // A login continuation is a signed provider request, never an arbitrary
  // return URL. Only rebuild the supported OAuth parameters on our own origin.
  async function resumeLogin(request: Request, signed: string) {
    if (!(await verifyOAuthQueryParams(signed, secret))) return failure();
    const params = new URLSearchParams(signed);
    if (params.has('ba_pl') || !aiAuthorizationRequest(params, resource)) return failure();
    const target = new URL('/api/auth/oauth2/authorize', origin);
    for (const name of [
      'client_id',
      'redirect_uri',
      'state',
      'resource',
      'response_type',
      'code_challenge',
      'code_challenge_method',
      'scope',
      'prompt',
    ]) {
      const value = params.get(name);
      if (value !== null) target.searchParams.set(name, value);
    }
    return authorize(new Request(target, { headers: { cookie: request.headers.get('cookie') ?? '' } }));
  }

  // Derive the displayed application and the required confirmation from the
  // same signed, session-bound request. Never trust a client-supplied app label.
  async function reviewConsent(signed: string, sessionId: string) {
    if (!(await verifyOAuthQueryParams(signed, secret))) return;
    const query = new URLSearchParams(signed);
    const input = aiAuthorizationRequest(query, resource);
    if (
      !input ||
      query.get('ba_pl') !== sessionId ||
      query.get('prompt') !== 'consent' ||
      query.get('scope') !== 'offline_access'
    )
      return;
    return { application: input.application, clientId: input.clientId };
  }

  // The caller derives both identifiers from the current SalesMora session.
  async function consent(
    request: Request,
    selected: Selection,
    decision: AIConsentDecision,
    approved: AIConsentGrants = {},
  ) {
    const parsed = aiConsentDecisionSchema.safeParse(decision);
    if (request.method !== 'POST' || request.headers.get('origin') !== origin || !parsed.success)
      return failure();
    const review = await reviewConsent(selected.query, selected.sessionId);
    if (!review) return failure();
    const { accept, confirmedLocalCodex } = parsed.data;
    if (accept && review.application === 'codex' && confirmedLocalCodex !== true) return failure();
    const consentRequest = new Request(origin + '/api/auth/oauth2/consent', {
      method: 'POST',
      headers: { origin, cookie: request.headers.get('cookie') ?? '', 'content-type': 'application/json' },
      body: JSON.stringify({ accept, oauth_query: selected.query }),
    });
    return selection.run({ ...selected, approved }, async () => {
      const response = await handler(consentRequest);
      if (!accept || !response.ok) return response;
      const prepared = selection.getStore()?.prepared;
      if (!prepared) return failure();
      const { url } = await response.clone().json();
      if (typeof url !== 'string' || !new URL(url).searchParams.get('code')) return failure();
      // Persist the per-client consent before handing the authorization code to the browser.
      const updated = await db('oauthConsent').where({
        referenceId: prepared.referenceId,
        userId: selected.userId,
        clientId: review.clientId,
      }).update({
        salesmoraCustomerGrants: prepared.customerGrants,
        salesmoraModuleGrants: prepared.moduleGrants,
      });
      return updated ? response : failure();
    });
  }

  async function token(request: Request) {
    // Keep the workspace locked until Better Auth finishes issuing credentials.
    // On errors roll back pending activation without undoing provider replay checks.
    if (
      request.method !== 'POST' ||
      request.url !== origin + '/api/auth/oauth2/token' ||
      request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded'
    )
      return failure();
    try {
      return await db.transaction(async (trx) => {
        const response = await exchange.run(trx, () => handler(request));
        if (!response.ok) throw response;
        return response;
      });
    } catch (error) {
      if (error instanceof Response) return error;
      throw error;
    }
  }
  return {
    metadata,
    resourceMetadata: {
      resource,
      authorization_servers: [origin],
      scopes_supported: options.scopes,
      bearer_methods_supported: ['header'],
    },
    jwks: () => handler(new Request(origin + '/api/auth/jwks')),
    loginPage: options.loginPage,
    consentPage: options.consentPage,
    resource,
    register,
    authorize,
    resumeLogin,
    reviewConsent,
    consent,
    token,
  };
}
