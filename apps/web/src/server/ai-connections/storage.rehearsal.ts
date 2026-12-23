/** Exercise the real PostgreSQL adapter without mounting HTTP routes or using any existing account. */
import assert from 'node:assert/strict';
import { createPublicKey, verify, createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { betterAuth } from 'better-auth';
import {
  AuthorizationAccessError,
  admitAIConnection,
  aiConsentWorkspace,
  listAIConnections,
  changeAIConnection,
  createDatabase,
  createAuthPool,
  initializeWorkspacePolicy,
  PlanCapacityError,
  changeAICustomer,
  checkAICustomerExport,
  createCustomer,
  readAICustomer,
  CustomerDuplicateError,
  CustomerConflictError,
  createAIEstimateDraft,
  readAIEstimateDraft,
  updateAIEstimateDraft,
  prepareAIEstimateRevisionDraft,
  confirmAIEstimateRevisionDraft,
  readAIEstimateRevisionDraft,
  updateAIEstimateRevisionDraft,
  searchAIEstimates,
  readAIEstimateRevisionHistory,
  prepareAIEstimateArchive,
  prepareAIFieldOperation,
  confirmAIFieldOperation,
  readAIFieldVisit,
  listAIUnscheduledVisits,
  readAIFieldTasks,
  confirmAIEstimateArchive,
  readEstimateDecisionReview,
  recordEstimateDecision,
  readEstimateBusinessProfile,
  readEstimateSharingReview,
  saveEstimateBusinessProfile,
  shareEstimate,
  EstimateDraftConflictError,
  createAIInvoiceDraft,
  createInvoiceDelivery,
  processInvoiceEmails,
  readAIInvoiceDraft,
  searchAIInvoiceDrafts,
  updateAIInvoiceDraft,
  issueInvoice,
  readInvoiceIssuanceReview,
  readAIIssuedInvoice,
  reviewAIEstimateAction,
  reviewAIInvoiceAction,
  readInvoicePayment,
  mutateInvoicePayment,
  searchAIIssuedInvoices,
  openAIInvoiceConversion,
  InvoiceDraftConflictError,
  createAIWorkOrderDraft,
  readAIWorkOrderDraft,
  updateAIWorkOrderDraft,
  searchAIWorkOrders,
  readAIOperationalWorkOrder,
  WorkOrderConflictError,
  searchAIJobs,
  readAIJob,
  updateAIJob,
  JobConflictError,
  JobValidationError,
  searchAIMaterials,
  readAIMaterial,
  changeAIMaterial,
  MaterialConflictError,
  MaterialValidationError,
  changeAIService,
  searchAIServices,
  ServiceSettingsConflict,
  ServiceSettingsInvalid,
  searchAIWebsiteDrafts,
  readAIWebsiteDraft,
  createAIWebsiteDraft,
  updateAIWebsiteDraft,
  createCaptureDraft,
  CaptureDraftConflictError,
  readAIJobVisitRange,
  searchAIWorkflows,
  readAIWorkflow,
  pauseAIWorkflow,
  WorkflowConflictError,
  withWorkspaceAuthorization,
  readLeadReportInTransaction,
  readAIFilteredLeadIntake,
  checkAILeadReportExport,
  listHomeIntakeInTransaction,
  readAIHomeIntakeCounts,
  readAIIntegrationSetupStatus,
  readAISavedProviderStatus,
  readAIWorkflowConfiguration,
  openAIWorkflowReview,
  readAIReportSummary,
  readAIHomeJobSummary,
  readAIHomeActivity,
  readAIMaterialPrice,
  checkAIMaterialExport,
  readAIOperationalDefaults,
} from '@salesmora/data';
import { migrateFreshBaseline } from '@salesmora/data/baseline-runner';
import {
  aiCustomerManagementPermissions, aiModuleGrantKeys, customerMarketingNoticeVersion, initialCaptureSetupConfiguration, permissionIds,
  type AIApplication, type AIConsentGrants, type AIReadAuthority, type PermissionId,
} from '@salesmora/contracts';
import { createAIProvider } from './provider';
import { continueFlow, completeFlow, flowCookie, readFlow } from './browser-flow';

const env = fileURLToPath(new URL('../../../../../.env.local', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const connection = process.env.TEST_DATABASE_URL;
if (
  !connection ||
  connection === process.env.DATABASE_URL ||
  !new URL(connection).pathname.endsWith('_test') ||
  !['localhost', '127.0.0.1'].includes(new URL(connection).hostname) ||
  !process.env.DB_WEB_PASSWORD
) {
  throw new Error('Use an isolated local test database with the web runtime role.');
}
const name = 'ai_storage_' + randomUUID().replaceAll('-', '') + '_test';
const scratch = new URL(connection);
scratch.pathname = '/' + name;
const owner = createDatabase(connection),
  db = createDatabase(scratch.toString());
scratch.username = 'salesmora_web';
scratch.password = process.env.DB_WEB_PASSWORD;
const pool = createAuthPool(scratch.toString());
const web = createDatabase(scratch.toString());
const random = () => randomBytes(32).toString('base64url');
const origin = 'https://fixture.example.test';
const workspaceId = randomUUID();
let referenceId: string;
let created = false;
try {
  await owner.raw('CREATE DATABASE ??', [name]);
  created = true;
  await migrateFreshBaseline(db);
  assert.equal((await migrateFreshBaseline(db))[1].length, 0);
  await runRehearsal();
} finally {
  await web.destroy();
  await pool.end();
  await db.destroy();
  if (created) await owner.raw('DROP DATABASE ??', [name]);
  await owner.destroy();
}

async function runRehearsal() {
  const secret = random();
  const provider = createAIProvider(web, pool, origin, secret, permissionIds);
  const { resource } = provider;
  const metadata = await provider.metadata();
  assert.equal(metadata.issuer, origin);
  assert.equal(metadata.authorization_response_iss_parameter_supported, true);
  assert.equal(metadata.registration_endpoint, origin + '/api/auth/oauth2/register');
  assert.deepEqual(provider.resourceMetadata.authorization_servers, [metadata.issuer]);
  // Sign in via a separate Better Auth instance, as the web application does.
  const auth = betterAuth({
    baseURL: origin,
    secret,
    database: pool,
    emailAndPassword: { enabled: true },
    user: {
      modelName: 'users',
      additionalFields: {
        termsVersion: { type: 'string', input: false, defaultValue: 'test' },
        termsAcceptedAt: { type: 'date', input: false, defaultValue: () => new Date() },
      },
    },
    session: { modelName: 'sessions' },
    account: { modelName: 'accounts' },
    verification: { modelName: 'verifications', storeIdentifier: 'hashed' },
  });
  const request = (path: string, body?: Record<string, unknown> | URLSearchParams, cookie?: string) => {
    const form = body instanceof URLSearchParams;
    const input = new Request(origin + '/api/auth' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        origin,
        ...(cookie ? { cookie } : {}),
        ...(body ? { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' } : {}),
      },
      body: form ? body : JSON.stringify(body),
    });
    if (path === '/oauth2/register') return provider.register(input);
    if (path.startsWith('/oauth2/authorize?')) return provider.authorize(input);
    return path === '/oauth2/token' ? provider.token(input) : auth.handler(input);
  };
  const password = random();
  const signup = await request('/sign-up/email', {
    name: 'Fixture',
    email: 'test@example.test',
    password,
  });
  assert.ok(signup.ok, 'Fixture signup failed');
  const cookie = signup.headers
    .getSetCookie()
    .map((x) => x.split(';')[0])
    .join('; ');
  const userId: string = (await signup.json()).user.id;
  await db.transaction(async (trx) => {
    await trx('workspaces').insert({
      id: workspaceId,
      ownerId: userId,
      businessName: 'Fixture',
      businessType: 'test',
      postalCode: '',
      serviceRange: '',
    });
    await trx('workspaceMemberships').insert({ workspaceId, userId, role: 'owner' });
    await initializeWorkspacePolicy(trx, { workspaceId, userId });
  });
  const member = { workspaceId, userId };
  assert.equal((await db('workspaceMemberships').where(member).first()).aiConnectionsEnabled, false);

  const slot = { ...member, application: 'claude' };
  const connect = () =>
    web.transaction((trx) => admitAIConnection(trx, member, 'claude', { kind: 'connect' }));
  await assert.rejects(connect(), AuthorizationAccessError);
  const eligibility = (actor: typeof member, memberId: string, enabled: boolean) =>
    changeAIConnection(web, actor, { action: 'eligibility', workspaceId, memberId, enabled });
  const disconnect = (actor: typeof member, connectionId: string) =>
    changeAIConnection(web, actor, { action: 'disconnect', workspaceId, connectionId });
  await eligibility(member, userId, true);
  assert.equal((await listAIConnections(web, member)).used, 0);
  await assert.rejects(connect(), PlanCapacityError);
  await db('workspaceSubscriptions').insert({
    workspaceId,
    plan: 'standard',
    status: 'active',
    catalogVersion: 'test',
    paidThrough: new Date(Date.now() + 86400000),
  });
  if (process.argv.includes('--browser')) {
    const { runBrowser } = await import('./release.rehearsal');
    await runBrowser(scratch.toString(), secret, password);
    return;
  }
  if (process.argv.includes('--codex')) {
    const { runCodex } = await import('./codex.rehearsal');
    const sessionId = (await db('sessions').where({ userId }).first('id')).id;
    await runCodex(web, pool, secret, { ...member, sessionId, cookie });
    return;
  }
  const change = (fields: Record<string, unknown>) =>
    db('workspaceSubscriptions').where({ workspaceId }).update(fields);
  await change({ plan: 'starter', intendedPlan: 'premium' });
  assert.equal(await aiConsentWorkspace(web, userId, 'claude'), undefined);
  await assert.rejects(connect(), PlanCapacityError);
  await change({ plan: 'standard', paidThrough: new Date(0) });
  await assert.rejects(connect(), PlanCapacityError);
  await change({ status: 'past_due', recoveryUntil: new Date(Date.now() + 86400000) });
  await assert.rejects(
    web.transaction(async (trx) => {
      await admitAIConnection(trx, member, 'claude', { kind: 'connect' });
      throw Error('grant failed');
    }),
    /grant failed/,
  );
  await change({ status: 'active', paidThrough: new Date(Date.now() + 86400000), recoveryUntil: null });
  const devices = await Promise.all([connect(), connect()]);
  assert.equal(devices.filter((d) => d.created).length, 1);
  referenceId = devices[0].id;
  assert.equal(devices[1].id, referenceId);
  const renew = () =>
    web.transaction((trx) =>
      admitAIConnection(trx, member, 'claude', { kind: 'renew', connectionId: referenceId }),
    );
  assert.deepEqual(await renew(), { id: referenceId, created: false });
  await assert.rejects(db('aiConnections').insert(slot), { code: '23505' });
  await assert.rejects(db('aiConnections').insert({ ...slot, workspaceId: randomUUID() }), { code: '23503' });
  await assert.rejects(db('aiConnections').insert({ ...slot, application: 'other' }), { code: '23514' });
  const grantApp = (app: 'codex' | 'chatgpt') =>
    web.transaction((trx) => admitAIConnection(trx, member, app, { kind: 'connect' }));
  const race = await Promise.allSettled([grantApp('codex'), grantApp('chatgpt')]);
  assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(race.some((r) => r.status === 'rejected' && r.reason instanceof PlanCapacityError));
  assert.deepEqual(await aiConsentWorkspace(web, userId, 'claude'), { id: workspaceId, name: 'Fixture' });
  assert.equal(
    await aiConsentWorkspace(web, userId, race[0].status === 'fulfilled' ? 'chatgpt' : 'codex'),
    undefined,
  );
  await change({ plan: 'premium' });
  await grantApp('codex');
  await grantApp('chatgpt');
  await change({ intendedPlan: 'standard' });
  assert.equal((await db('aiConnections').where(member)).length, 3);

  const sessionId = (await db('sessions').where({ userId }).first('id')).id;
  const registrations = new Map<string, string>();
  async function authorizeDevice(redirect_uri: string, installation = 1) {
    const local = redirect_uri.startsWith('http://127.0.0.1:');
    const key = redirect_uri + installation;
    if (!registrations.has(key)) {
      const registration = await request('/oauth2/register', {
        application_type: local ? 'native' : 'web',
        client_name: 'Test device',
        redirect_uris: [redirect_uri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        scope: 'offline_access',
      });
      assert.ok(registration.ok, 'Registration failed');
      registrations.set(key, (await registration.json()).client_id);
    }
    const client_id = registrations.get(key)!;
    const code_verifier = random(),
      state = random();
    const query = new URLSearchParams({
      client_id,
      redirect_uri,
      response_type: 'code',

      resource,
      state,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(code_verifier).digest('base64url'),
    });
    const start = await request('/oauth2/authorize?' + query);
    const first = await continueFlow(provider, start);
    assert.equal(first.status, 303);
    const login = new URL(first.headers.get('location')!);
    assert.equal(login.pathname, provider.loginPage);
    assert.equal(login.searchParams.size, 1);
    const id = login.searchParams.get('flow')!;
    const signed = readFlow(first.cookies.get(flowCookie(id))?.value);
    assert.ok(signed);
    const response = await provider.resumeLogin(new Request(login, { headers: { cookie } }), signed);
    const second = await continueFlow(provider, response, id);
    assert.equal(second.status, 303);
    const page = new URL(second.headers.get('location')!);
    assert.equal(page.pathname, provider.consentPage);
    assert.equal(page.searchParams.get('flow'), id);
    const continuation = readFlow(second.cookies.get(flowCookie(id))?.value);
    assert.ok(continuation);
    const selected = { workspaceId, userId, sessionId, query: continuation };
    const consentRequest = new Request(origin + '/api/ai-connections/consent', {
      method: 'POST',
      headers: { origin, cookie },
    });
    const review = await provider.reviewConsent(selected.query, sessionId);
    assert.ok(review);
    if (local) {
      assert.equal(review.application, 'codex');
      const denied = await provider.consent(consentRequest, selected, { accept: true });
      assert.equal(denied.status, 400);
    }
    const finish = async (accept: boolean, grants?: AIConsentGrants) =>
      completeFlow(
        provider,
        id,
        selected.query,
        await provider.consent(consentRequest, selected, {
          accept,
          ...(accept && local ? { confirmedLocalCodex: true as const } : {}),
        }, grants),
        accept,
      );
    assert.equal(
      (
        await provider.consent(
          consentRequest,
          { ...selected, query: selected.query + '&state=other' },
          { accept: true },
        )
      ).status,
      400,
    );
    assert.equal(
      (await provider.consent(consentRequest, { ...selected, sessionId: randomUUID() }, { accept: true }))
        .status,
      400,
    );
    return { client_id, code_verifier, state, finish };
  }
  async function device(
    application: AIApplication = 'claude',
    invalidVerifier = false,
    installation = 1,
    accepted: AIConsentGrants = {},
  ) {
    const redirect_uri =
      application === 'codex'
        ? 'http://127.0.0.1:' + (49150 + installation) + '/callback/TestNonce_' + installation
        : application === 'claude'
          ? 'https://claude.ai/api/mcp/auth_callback'
          : 'https://chatgpt.com/connector_platform_oauth_redirect';
    const { client_id, code_verifier, state, finish } = await authorizeDevice(redirect_uri, installation);
    const consent = await finish(true, accepted);
    assert.ok(consent.ok, 'Consent failed');
    const callback = new URL((await consent.json()).url);
    assert.ok(callback.searchParams.get('state') === state);
    assert.equal(callback.searchParams.get('iss'), origin);
    const code = callback.searchParams.get('code');
    assert.ok(code);
    const issue = (args: Record<string, string>) =>
      request('/oauth2/token', new URLSearchParams({ client_id, resource, ...args }));
    const pending = await db('aiConnections')
      .where({ ...member, application })
      .first();
    const before = await listAIConnections(web, member);
    if (pending.pending)
      assert.equal(
        before.members[0].connections.some((c) => c.id === pending.id),
        false,
      );
    const exchange = await issue({
      grant_type: 'authorization_code',
      redirect_uri,
      code,
      code_verifier: invalidVerifier ? random() : code_verifier,
    });
    if (invalidVerifier) {
      assert.equal(exchange.status, 401);
      assert.equal((await listAIConnections(web, member)).used, before.used);
      return async () => exchange;
    }
    assert.ok(exchange.ok, 'Token exchange failed');
    const tokens = await exchange.json();
    assert.equal(tokens.expires_in, 900);
    assert.ok(tokens.refresh_token);
    const claims = JSON.parse(Buffer.from(tokens.access_token.split('.')[1], 'base64url').toString());
    const [header, payload, signature] = tokens.access_token.split('.');
    const { kid, alg } = JSON.parse(Buffer.from(header, 'base64url').toString());
    assert.equal(alg, 'EdDSA');
    const jwks = await (await provider.jwks()).json();
    const key = jwks.keys.find((key: { kid: string }) => key.kid === kid);
    assert.ok(key && !key.d);
    assert.ok(
      verify(
        null,
        Buffer.from(header + '.' + payload),
        createPublicKey({ key, format: 'jwk' }),
        Buffer.from(signature, 'base64url'),
      ),
    );
    assert.equal(claims.iss, origin);
    assert.equal(claims.client_id, client_id);
    assert.equal(claims.exp - claims.iat, 900);
    assert.equal(claims.workspace, workspaceId);
    assert.equal(claims.sub, userId);
    assert.equal(claims.application, application);
    assert.equal(claims.connection, pending.id);
    if (application === 'claude') referenceId = claims.connection;
    assert.equal(claims.grants['leads.read'], 'workspace');
    assert.equal(claims.grants['leads.delete'], undefined);
    assert.equal(claims.grants['customers.read'], 'workspace');
    for (const permission of aiCustomerManagementPermissions)
      assert.equal(claims.grants[permission], accepted.customerGrants?.[permission]);
    for (const grant of aiModuleGrantKeys)
      assert.equal(claims.grants[grant], accepted.moduleGrants?.[grant]);
    assert.deepEqual([claims.aud].flat(), [resource]);
    const row = await db('oauthRefreshToken')
      .where({ referenceId: pending.id, userId, clientId: client_id })
      .first();
    assert.ok(row && row.token !== tokens.refresh_token);
    return (refresh_token: string = tokens.refresh_token) =>
      issue({ grant_type: 'refresh_token', refresh_token });
  }
  for (const redirects of [
    ['https://unrecognized.example.test/callback'],
    ['https://claude.ai/api/mcp/auth_callback', 'https://chatgpt.com/connector_platform_oauth_redirect'],
  ]) {
    const rejected = await request('/oauth2/register', { client_name: 'Claude', redirect_uris: redirects });
    assert.equal(rejected.status, 400);
  }
  const oldId = referenceId;
  const oldDevices = [await device(), await device('claude', false, 2)];
  await disconnect(member, oldId);
  assert.equal((await listAIConnections(web, member)).used, 2);
  const canceled = await authorizeDevice('https://claude.ai/api/mcp/auth_callback');
  const denied = new URL((await (await canceled.finish(false)).json()).url);
  assert.equal(denied.searchParams.get('error'), 'access_denied');
  assert.equal((await db('aiConnections').where(slot)).length, 0);
  await device('claude', true);
  assert.equal((await listAIConnections(web, member)).used, 2);
  for (const refresh of oldDevices) assert.equal((await refresh()).status, 400);
  const first = await device(),
    second = await device('claude', false, 2);
  await assert.rejects(disconnect(member, oldId), AuthorizationAccessError);
  assert.equal((await listAIConnections(web, member)).used, 3);
  assert.equal((await db('aiConnections').where(slot)).length, 1);
  assert.equal((await db('oauthRefreshToken').where({ referenceId })).length, 2);
  assert.equal((await db('oauthConsent').where({ referenceId })).length, 2);
  const other = randomUUID();
  await db('users').insert({
    id: other,
    name: 'Other',
    email: 'other@example.test',
    createdAt: new Date(),
    updatedAt: new Date(),
    termsVersion: 'test',
    termsAcceptedAt: new Date(),
  });
  // Valid user and valid connection, but the wrong combination must fail.
  await assert.rejects(db('oauthConsent').where({ referenceId }).update({ userId: other }), {
    code: '23503',
  });
  await assert.rejects(db('oauthRefreshToken').where({ referenceId }).update({ userId: other }), {
    code: '23503',
  });
  const localApp = await db('aiConnections')
    .where({ ...member, application: 'codex' })
    .first();
  await disconnect(member, localApp.id);
  const codex = await device('codex');
  const laptop = await device('codex', false, 2);
  const codexRows = await db('aiConnections').where({ ...member, application: 'codex' });
  assert.equal(codexRows.length, 1);
  assert.equal((await db('oauthRefreshToken').where({ referenceId: codexRows[0].id })).length, 2);
  const legacyRefresh = await codex();
  assert.ok(legacyRefresh.ok);
  const legacyAccess = (await legacyRefresh.json()).access_token;
  const legacyClaims = JSON.parse(Buffer.from(legacyAccess.split('.')[1], 'base64url').toString());
  assert.equal(legacyClaims.grants['customers.read'], 'workspace');
  for (const permission of aiCustomerManagementPermissions)
    assert.equal(legacyClaims.grants[permission], undefined);
  for (const grant of aiModuleGrantKeys)
    assert.equal(legacyClaims.grants[grant], undefined);
  assert.ok((await laptop()).ok);
  const chat = await device('chatgpt', false, 1, {
    customerGrants: { 'customers.detail': 'workspace', 'customers.update': 'workspace' },
    moduleGrants: {
      'estimates.draft.detail': 'assigned_job', 'estimates.create': 'workspace',
      'estimates.revision.draft': 'assigned_job',
      'estimates.revision.detail': 'assigned_job',
      'estimates.search': 'assigned_job', 'estimates.archive': 'workspace',
      'invoices.issued.detail': 'workspace', 'workorders.operational.detail': 'assigned_job',
      'estimates.action.handoff': 'assigned_job', 'invoices.action.handoff': 'workspace',
      'invoices.draft.detail': 'workspace', 'workorders.create': 'enabled',
      'jobs.detail': 'assigned', 'materials.manage': 'enabled',
      'settings.services.manage': 'enabled', 'leadCapture.draft.detail': 'workspace', 'leadCapture.update': 'workspace',
      'calendar.visits.detail': 'enabled', 'workflows.detail': 'enabled',
      'reports.leads.intake.detail': 'enabled', 'home.intake.detail': 'enabled', 'integrations.setup.detail': 'enabled', 'intake.dismiss': 'workspace',
      'workflows.configuration': 'enabled', 'leadCapture.published.detail': 'enabled',
      'reports.operations.scope': 'assigned', 'reports.jobs.summary': 'enabled', 'reports.scope.jobs.read': 'assigned',
      'home.activity.detail': 'workspace', 'home.activity.leads': 'workspace', 'settings.defaults.detail': 'enabled',
    },
  });
  const ownerExport = await db('workspaceRolePolicies')
    .where({ workspaceId, role: 'owner', permission: 'leads.export' })
    .first();
  assert.ok(ownerExport);
  await db('workspaceRolePolicies')
    .where({ workspaceId, role: 'owner', permission: 'leads.export' })
    .delete();
  const chatRefresh = await chat();
  assert.ok(chatRefresh.ok);
  const chatToken = await chatRefresh.json();
  const renewed = JSON.parse(Buffer.from(chatToken.access_token.split('.')[1], 'base64url').toString());
  assert.equal(renewed.application, 'chatgpt');
  assert.equal(renewed.grants['leads.export'], undefined);
  assert.equal(renewed.grants['customers.detail'], 'workspace');
  assert.equal(renewed.grants['customers.update'], 'workspace');
  assert.equal(renewed.grants['customers.archive'], undefined);
  assert.equal(renewed.grants['estimates.draft.detail'], 'assigned_job');
  assert.equal(renewed.grants['estimates.create'], 'workspace');
  assert.equal(renewed.grants['estimates.update'], undefined);
  assert.equal(renewed.grants['estimates.revision.draft'], 'assigned_job');
  assert.equal(renewed.grants['estimates.revision.detail'], 'assigned_job');
  assert.equal(renewed.grants['estimates.revision.update'], undefined);
  assert.equal(renewed.grants['estimates.search'], 'assigned_job');
  assert.equal(renewed.grants['estimates.archive'], 'workspace');
  assert.equal(renewed.grants['estimates.history'], undefined);
  assert.equal(renewed.grants['invoices.issued.detail'], 'workspace');
  assert.equal(renewed.grants['estimates.action.handoff'], 'assigned_job');
  assert.equal(renewed.grants['invoices.action.handoff'], 'workspace');
  assert.equal(renewed.grants['workorders.operational.detail'], 'assigned_job');
  assert.equal(renewed.grants['invoices.draft.detail'], 'workspace');
  assert.equal(renewed.grants['workorders.create'], 'enabled');
  assert.equal(renewed.grants['invoices.update'], undefined);
  assert.equal(renewed.grants['jobs.detail'], 'assigned');
  assert.equal(renewed.grants['jobs.update'], undefined);
  assert.equal(renewed.grants['materials.manage'], 'enabled');
  assert.equal(renewed.grants['settings.services.manage'], 'enabled');
  assert.equal(renewed.grants['settings.services.detail'], undefined);
  assert.equal(renewed.grants['leadCapture.draft.detail'], 'workspace');
  assert.equal(renewed.grants['leadCapture.update'], 'workspace');
  assert.equal(renewed.grants['leadCapture.create'], undefined);
  assert.equal(renewed.grants['calendar.visits.detail'], 'enabled');
  assert.equal(renewed.grants['workflows.detail'], 'enabled');
  assert.equal(renewed.grants['workflows.pause'], undefined);
  assert.equal(renewed.grants['reports.leads.intake.detail'], 'enabled');
  assert.equal(renewed.grants['workflows.configuration'], 'enabled');
  assert.equal(renewed.grants['leadCapture.published.detail'], 'enabled');
  assert.equal(renewed.grants['leadCapture.revision.draft'], undefined);
  assert.equal(renewed.grants['reports.operations.scope'], 'assigned');
  assert.equal(renewed.grants['reports.scope.jobs.read'], 'assigned');
  assert.equal(renewed.grants['reports.scope.calendar.read'], undefined);
  assert.equal(renewed.grants['home.activity.leads'], 'workspace');
  assert.equal(renewed.grants['home.activity.jobs'], undefined);
  assert.equal(renewed.grants['settings.defaults.detail'], 'enabled');
  assert.equal(renewed.grants['reports.leads.export'], undefined);
  assert.equal(renewed.grants['home.intake.detail'], 'enabled');
  assert.equal(renewed.grants['integrations.setup.detail'], 'enabled');
  assert.equal(renewed.grants['intake.dismiss'], 'workspace');
  assert.equal((await chat()).status, 400, 'Spent refresh token was accepted');
  assert.equal((await chat(chatToken.refresh_token)).status, 400, 'Replayed token family survived');
  await db('workspaceRolePolicies').insert(ownerExport);
  // Change ownership atomically so the signed-in member becomes Field.
  await db.transaction(async (trx) => {
    await trx('workspaces').where({ id: workspaceId }).update({ ownerId: other });
    await trx('workspaceMemberships').where(member).update({ role: 'field' });
    await trx('workspaceMemberships').insert({ workspaceId, userId: other, role: 'owner' });
  });
  const refreshed = await first();
  assert.ok(refreshed.ok, 'First device failed to renew');
  const updated = await refreshed.json();
  const narrowed = JSON.parse(Buffer.from(updated.access_token.split('.')[1], 'base64url').toString());
  assert.equal(narrowed.grants['leads.read'], 'assigned');
  assert.equal(narrowed.grants['leads.archive'], undefined);
  assert.equal(narrowed.grants['customers.detail'], undefined);
  await db.transaction(async (trx) => {
    await trx('workspaces').where({ id: workspaceId }).update({ ownerId: userId });
    await trx('workspaceMemberships').where(member).update({ role: 'owner' });
    await trx('workspaceMemberships').where({ workspaceId, userId: other }).delete();
  });
  const rotated = updated.refresh_token;
  assert.ok(rotated);
  assert.equal((await db('oauthAccessToken')).length, 0);
  await assert.rejects(
    db.transaction(async (trx) => {
      await trx('workspaceSubscriptions').where({ workspaceId }).update({ plan: 'standard' });
      assert.equal((await trx('aiConnections').where({ workspaceId })).length, 0);
      throw Error('billing rollback');
    }),
    /billing rollback/,
  );
  assert.equal((await db('aiConnections').where({ workspaceId })).length, 3);
  assert.equal((await db('oauthConsent').where({ referenceId })).length, 2);
  await change({ plan: 'standard' });
  assert.equal((await db('aiConnections').where({ workspaceId })).length, 0);
  await assert.rejects(renew(), AuthorizationAccessError);
  for (const table of ['oauthConsent', 'oauthRefreshToken']) assert.equal((await db(table)).length, 0);
  await grantApp('codex');
  assert.notEqual((await connect()).id, referenceId);
  await assert.rejects(renew(), AuthorizationAccessError);
  for (const response of [await first(rotated), await second()]) {
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, 'invalid_grant');
  }
  await db('workspaceMemberships').insert({
    workspaceId,
    userId: other,
    role: 'field',
  });
  const teammate = { workspaceId, userId: other };
  const personal = await listAIConnections(web, teammate);
  assert.equal(personal.canManage, false);
  assert.equal(personal.remaining, 0);
  assert.deepEqual(
    personal.members.map((m) => m.userId),
    [other],
  );
  assert.equal(personal.members[0].enabled, false);
  await assert.rejects(eligibility(teammate, other, true), AuthorizationAccessError);
  await assert.rejects(eligibility(member, randomUUID(), true), AuthorizationAccessError);
  await assert.rejects(
    listAIConnections(web, { workspaceId: randomUUID(), userId }),
    AuthorizationAccessError,
  );
  const ownerView = await listAIConnections(web, member);
  assert.equal(ownerView.members.length, 2);
  const ownerApp = ownerView.members.find((m) => m.userId === userId)!.connections[0];
  await assert.rejects(disconnect(teammate, ownerApp.id), AuthorizationAccessError);
  await eligibility(member, other, true);
  const otherConnect = () =>
    web.transaction((trx) =>
      admitAIConnection(trx, { workspaceId, userId: other }, 'claude', { kind: 'connect' }),
    );
  await assert.rejects(otherConnect(), PlanCapacityError);
  await change({ plan: 'premium' });
  const personalApp = await otherConnect();
  assert.equal((await listAIConnections(web, teammate)).remaining, null);
  await disconnect(teammate, personalApp.id);
  const replacement = await otherConnect();
  await disconnect(member, replacement.id);
  const secondWorkspace = randomUUID();
  await db.transaction(async (trx) => {
    await trx('workspaces').insert({
      id: secondWorkspace,
      ownerId: other,
      businessName: 'Other',
      businessType: 'test',
      postalCode: '',
      serviceRange: '',
    });
    await trx('workspaceMemberships').insert({ workspaceId: secondWorkspace, userId: other, role: 'owner' });
    await initializeWorkspacePolicy(trx, { workspaceId: secondWorkspace, userId: other });
  });
  await verifyCustomerOperations(member, { workspaceId: secondWorkspace, userId: other });
  await verifyEstimateDraftOperations(member, { workspaceId: secondWorkspace, userId: other });
  await verifyInvoiceDraftOperations(member, { workspaceId: secondWorkspace, userId: other });
  await verifyWorkOrderDraftOperations(member);
  await verifyJobManagement(member);
  await verifyFieldOperations(member, teammate);
  await verifyMaterialManagement(member, { workspaceId: secondWorkspace, userId: other });
  await verifyServiceManagement(member);
  await verifyWebsiteDraftOperations(member, { workspaceId: secondWorkspace, userId: other });
  await verifyPersonalVisitRange(member);
  await verifyWorkflowPause(member, { workspaceId: secondWorkspace, userId: other });
  await verifyReportAndHomeCounts(member, { workspaceId: secondWorkspace, userId: other });
  await verifyIntegrationSetupStatus(member, { workspaceId: secondWorkspace, userId: other });
  await verifyBatch4Projections(member);
  // A stale second membership cannot redirect consent away from the app's workspace.
  assert.equal((await aiConsentWorkspace(web, other, 'claude'))?.id, workspaceId);
  await assert.rejects(
    web.transaction((trx) =>
      admitAIConnection(trx, { workspaceId: secondWorkspace, userId: other }, 'claude', { kind: 'prepare' }),
    ),
    AuthorizationAccessError,
  );
  const [foreign] = await db('aiConnections')
    .insert({ workspaceId: secondWorkspace, userId: other, application: 'claude' })
    .returning('id');
  await assert.rejects(
    listAIConnections(web, { workspaceId: secondWorkspace, userId }),
    AuthorizationAccessError,
  );
  await assert.rejects(disconnect(member, foreign.id), AuthorizationAccessError);
  // Either the grant commits first and is removed or it observes the disabled membership.
  await Promise.all([
    otherConnect().catch((error) => assert.ok(error instanceof AuthorizationAccessError)),
    eligibility(member, other, false),
  ]);
  assert.equal((await db('aiConnections').where(teammate)).length, 0);
  assert.equal((await db('aiConnections').where({ id: foreign.id })).length, 1);
  await db('workspaces').where({ id: secondWorkspace }).delete();
  await db('workspaceMemberships').where(teammate).update({ role: 'admin' });
  assert.equal((await listAIConnections(web, teammate)).canManage, true);
  // Start the concurrent renewal scenario in a fresh rate window. The
  // preceding synthetic devices all share one test IP in this scratch DB.
  await db('rateLimits').update({ lastRequest: Date.now() - 120_000 });
  referenceId = (await connect()).id;
  const revokedDevice = await device();
  // A renewal may finish just before the disable transaction. Neither the
  // original nor a replacement credential may survive that transaction.
  const [racingRefresh] = await Promise.all([revokedDevice(), eligibility(teammate, userId, false)]);
  assert.ok(racingRefresh.ok || racingRefresh.status === 400);
  const lastRefresh = racingRefresh.ok ? (await racingRefresh.json()).refresh_token : undefined;
  assert.equal((await db('oauthRefreshToken').where({ referenceId })).length, 0);
  assert.equal((await listAIConnections(web, member)).used, 0);
  await assert.rejects(connect(), AuthorizationAccessError);
  await eligibility(member, userId, true);
  assert.notEqual((await connect()).id, referenceId);
  assert.equal((await revokedDevice(lastRefresh)).status, 400);
  await assert.rejects(renew(), AuthorizationAccessError);
  await grantApp('codex');
  await eligibility(teammate, other, false);
  await eligibility(teammate, other, true);
  await otherConnect();
  await db('workspaceMemberships').where({ workspaceId, userId: other }).delete();
  assert.equal((await db('aiConnections').where({ userId: other })).length, 0);
  assert.equal((await db('aiConnections').where(member)).length, 2);
  // Even two connections must be reauthorized. Replayed billing updates must
  // leave the new authorizations intact.
  await change({ plan: 'standard' });
  assert.equal((await db('aiConnections').where(member)).length, 0);
  const reconnected = await connect();
  await change({ plan: 'standard' });
  assert.deepEqual(await connect(), { id: reconnected.id, created: false });
  for (const table of [
    'aiConnections',
    'jwks',
    'oauthClient',
    'oauthResource',
    'oauthClientResource',
    'oauthConsent',
    'oauthRefreshToken',
    'oauthAccessToken',
    'oauthClientAssertion',
    'invoiceDraftUpdateReceipts',
    'workflowPauseReceipts',
    'aiEstimateRevisionReviews',
    'aiEstimateArchiveReviews',
    'aiFieldReviews',
  ]) {
    const { rows } = await db.raw(
      `SELECT rolname, has_table_privilege(rolname, ?, 'SELECT') AS visible FROM pg_roles WHERE rolname IN ('salesmora_web','salesmora_worker','salesmora_admin_app')`,
      ['public."' + table + '"'],
    );
    assert.ok(rows.some((r: { rolname: string }) => r.rolname === 'salesmora_web'));
    for (const r of rows) assert.equal(r.visible, r.rolname === 'salesmora_web', table + ' ' + r.rolname);
  }
  const { rows: revisionReviewRoles } = await db.raw(`
    SELECT rolname, has_table_privilege(rolname, 'public."aiEstimateRevisionReviews"', 'INSERT') AS insert,
      has_table_privilege(rolname, 'public."aiEstimateRevisionReviews"', 'UPDATE, DELETE') AS mutable
    FROM pg_roles WHERE rolname IN ('salesmora_web','salesmora_worker','salesmora_admin_app')
  `);
  for (const role of revisionReviewRoles) {
    assert.equal(role.insert, role.rolname === 'salesmora_web');
    assert.equal(role.mutable, false);
  }
  await change({ plan: 'starter' });
  assert.equal((await db('aiConnections').where(member)).length, 0);
  await assert.rejects(connect(), PlanCapacityError);
  await db('workspaces')
    .where({ id: workspaceId })
    .update({
      planOverride: 'standard',
      planOverrideId: randomUUID(),
      planOverrideReason: 'Testing override capacity',
      planOverrideEndsAt: new Date(Date.now() + 86400000),
    });
  await connect();
  await db('workspaceSubscriptions').where({ workspaceId }).delete();
  await db('workspaces').where({ id: workspaceId }).delete();
  assert.equal((await db('aiConnections')).length, 0);
  console.log(
    'PASS AI connection storage and renewal, role grants, Customers, document drafts, Jobs, Materials, Services, unpublished website drafts, Calendar, Workflows, Reports, Home and Integrations.',
  );
}

async function verifyJobManagement(member: { workspaceId: string; userId: string }) {
  const authority: AIReadAuthority = {
    workspace: member.workspaceId, sub: member.userId,
    grants: { 'leads.read': 'workspace', 'jobs.read': 'workspace', 'jobs.detail': 'assigned', 'jobs.update': 'assigned' },
  };
  const job = await db('jobs').where({ workspaceId: member.workspaceId }).first('id', 'jobNumber', 'version');
  await db('jobs').where({ id: job.id }).update({ postalCode: null, countryCode: null });
  const jobNumber = `J-${String(job.jobNumber).padStart(4, '0')}`;
  const read = () => readAIJob(web, authority, permissionIds, { jobNumber });
  const edit = {
    jobId: job.id, expectedVersion: job.version, submissionId: randomUUID(),
    fields: { title: 'Synthetic updated job', description: 'Smoke fixture description' },
  };
  const update = (value: unknown) => updateAIJob(web, authority, permissionIds, value);
  await assert.rejects(read(), AuthorizationAccessError);
  await assert.rejects(update(edit), AuthorizationAccessError);
  await db('jobTeamMembers').insert({ workspaceId: member.workspaceId, jobId: job.id, userId: member.userId });
  const previous = await read();
  const calendar = await db('calendarVisitRecords').where({ jobId: job.id }).select('visitId', 'endedAt');
  assert.throws(() => update({ ...edit, fields: { postalCode: '10001' } }), /unrecognized/i);
  await assert.rejects(updateAIJob(web, authority, permissionIds.filter(id => id !== 'jobs.update'), edit), AuthorizationAccessError);
  await assert.rejects(update({ ...edit, fields: { service: 'Unknown fixture service' } }), JobValidationError);
  const [saved, replay] = await Promise.all([update(edit), update(edit)]);
  assert.deepEqual(replay, saved);
  assert.deepEqual(await read(), { ...previous, ...edit.fields, version: previous.version + 1 });
  const { postalCode, countryCode } = await db('jobs').where({ id: job.id }).first('postalCode', 'countryCode');
  assert.equal(postalCode, null);
  assert.equal(countryCode, null);
  assert.deepEqual(await db('calendarVisitRecords').where({ jobId: job.id }).select('visitId', 'endedAt'), calendar);
  const results = await searchAIJobs(web, authority, permissionIds, { q: 'updated job' });
  assert.deepEqual(results.rows.map(row => row.id), [job.id]);
  await assert.rejects(update({ ...edit, submissionId: randomUUID() }), JobConflictError);
  await db('jobTeamMembers').where({ workspaceId: member.workspaceId, jobId: job.id, userId: member.userId }).delete();
  await assert.rejects(update(edit), AuthorizationAccessError);
  assert.deepEqual((await searchAIJobs(web, authority, permissionIds, { q: jobNumber })).rows, []);
}

async function verifyMaterialManagement(
  member: { workspaceId: string; userId: string },
  other: { workspaceId: string; userId: string },
) {
  const authority: AIReadAuthority = {
    workspace: member.workspaceId, sub: member.userId,
    grants: {
      'leads.read': 'workspace', 'materials.read': 'enabled', 'materials.detail': 'enabled', 'materials.manage': 'enabled',
    },
  };
  const apply = (name: Parameters<typeof changeAIMaterial>[3], value: unknown) =>
    changeAIMaterial(web, authority, permissionIds, name, value);
  const create = { submissionId: randomUUID(), item: { name: 'Synthetic catalog item', sku: 'Smoke_%1', unit: 'each', category: 'Fixtures' } };
  assert.throws(() => apply('create_material', { ...create, item: { ...create.item, priceCents: 100 } }), /unrecognized/i);
  const saved = await apply('create_material', create);
  assert.deepEqual(await apply('create_material', create), saved);
  const read = () => readAIMaterial(web, authority, permissionIds, { materialId: saved.id });
  const original = await read();
  assert.deepEqual(original, { ...saved, ...create.item, supplier: '', archived: false });
  assert.deepEqual((await searchAIMaterials(web, authority, permissionIds, { q: '_%' })).rows.map(row => row.id), [saved.id]);
  await assert.rejects(readAIMaterial(web, { ...authority, workspace: other.workspaceId, sub: other.userId },
    permissionIds, { materialId: saved.id }), AuthorizationAccessError);
  await assert.rejects(apply('create_material', {
    ...create, submissionId: randomUUID(), item: { name: 'Duplicate fixture', sku: 'smoke_%1' },
  }), MaterialValidationError);
  const edit = { materialId: saved.id, expectedVersion: 1, submissionId: randomUUID(), item: { supplier: 'Synthetic supplier' } };
  const changed = await apply('update_material', edit);
  assert.deepEqual(await read(), { ...original, ...edit.item, version: changed.version });
  await assert.rejects(apply('update_material', { ...edit, submissionId: randomUUID() }), MaterialConflictError);
  await assert.rejects(changeAIMaterial(web, authority, permissionIds.filter(id => id !== 'materials.manage'), 'update_material', edit),
    AuthorizationAccessError);
  const archive = { materialId: saved.id, expectedVersion: changed.version, submissionId: randomUUID() };
  const archived = await apply('archive_material', archive);
  assert.equal((await read()).archived, true);
  assert.deepEqual((await searchAIMaterials(web, authority, permissionIds, { q: '_%' })).rows, []);
  await assert.rejects(readAIMaterial(web, { ...authority, grants: { ...authority.grants, 'materials.manage': undefined } },
    permissionIds, { materialId: saved.id }), AuthorizationAccessError);
  const restore = { materialId: saved.id, expectedVersion: archived.version, submissionId: randomUUID() };
  const restored = await apply('restore_material', restore);
  assert.deepEqual(await apply('restore_material', restore), restored);
  assert.equal((await read()).archived, false);
}

async function verifyServiceManagement(member: { workspaceId: string; userId: string }) {
  const authority: AIReadAuthority = {
    workspace: member.workspaceId, sub: member.userId,
    grants: { 'leads.read': 'workspace', 'settings.business.read': 'enabled', 'settings.services.detail': 'enabled', 'settings.services.manage': 'enabled' },
  };
  const apply = (name: Parameters<typeof changeAIService>[3], input: unknown) =>
    changeAIService(web, authority, permissionIds, name, input);
  const search = (q?: string) => searchAIServices(web, authority, permissionIds, { q });
  const initial = await search();
  const create = { name: 'Synthetic service_%', expectedVersion: initial.version, submissionId: randomUUID() };
  const [saved, repeated] = await Promise.all([apply('create_service', create), apply('create_service', create)]);
  assert.deepEqual(repeated, saved);
  assert.deepEqual((await search('_%')).rows, [{ id: saved.id, name: create.name, status: 'active' }]);
  await assert.rejects(apply('create_service', {
    ...create, expectedVersion: saved.version, name: create.name.toUpperCase(), submissionId: randomUUID(),
  }), ServiceSettingsInvalid);
  const rename = { serviceId: saved.id, name: 'Renamed synthetic service', expectedVersion: saved.version, submissionId: randomUUID() };
  await assert.rejects(apply('rename_service', { ...rename, expectedVersion: initial.version }), ServiceSettingsConflict);
  await assert.rejects(changeAIService(web, authority, permissionIds.filter(id => id !== 'settings.business.update'), 'rename_service', rename),
    AuthorizationAccessError);
  await assert.rejects(changeAIService(web, { ...authority, grants: { ...authority.grants, 'settings.services.manage': undefined } }, permissionIds, 'rename_service', rename),
    AuthorizationAccessError);
  const renamed = await apply('rename_service', rename);
  assert.equal(renamed.name, rename.name);
  assert.equal((await db('workspaceServices').where({ id: saved.id }).first('service')).service, create.name);
  const workflow = { id: randomUUID(), workspaceId: member.workspaceId };
  await db('workflows').insert({
    ...workflow, name: 'Synthetic archive guard', rule: 'Synthetic rule', status: 'active',
    definition: JSON.stringify({ kind: 'assigned_lead_cold', service: saved.id, recipient: 'Office', businessDays: 3, localTime: '09:00' }),
  });
  const archive = { serviceId: saved.id, expectedVersion: renamed.version, submissionId: randomUUID() };
  await assert.rejects(apply('archive_service', archive), /Pause active workflows/);
  assert.equal((await search()).version, renamed.version);
  await db('workflows').where(workflow).update({ status: 'paused' });
  const archived = await apply('archive_service', archive);
  assert.equal((await search(rename.name)).rows[0].status, 'archived');
  const restore = { serviceId: saved.id, expectedVersion: archived.version, submissionId: randomUUID() };
  assert.equal((await apply('restore_service', restore)).status, 'active');
}

async function verifyWebsiteDraftOperations(
  member: { workspaceId: string; userId: string },
  other: { workspaceId: string; userId: string },
) {
  const authority: AIReadAuthority = {
    workspace: member.workspaceId, sub: member.userId, grants: {
      'leads.read': 'workspace', 'leadCapture.read': 'workspace', 'leadCapture.draft.detail': 'workspace',
      'leadCapture.create': 'enabled', 'leadCapture.update': 'workspace',
    },
  };
  const create = { name: 'Synthetic site_%', content: { title: 'Fixture title' }, submissionId: randomUUID() };
  await assert.rejects(createAIWebsiteDraft(web, authority, permissionIds, { ...create, content: { privacy: null } }), /unrecognized/i);
  const [saved, repeated] = await Promise.all([
    createAIWebsiteDraft(web, authority, permissionIds, create), createAIWebsiteDraft(web, authority, permissionIds, create),
  ]);
  assert.deepEqual(repeated, saved);
  const source = { sourceId: saved.id };
  const read = () => readAIWebsiteDraft(web, authority, permissionIds, source);
  const draft = () => db('captureSourceDrafts').where(source).first('configuration');
  const previous = await read();
  const original = (await draft()).configuration;
  assert.equal(previous.content.title, create.content.title);
  assert.equal(previous.content.submitLabel, 'Send request');
  assert.deepEqual((await searchAIWebsiteDrafts(web, authority, permissionIds, { q: '_%' })).rows.map(row => row.id), [saved.id]);
  await assert.rejects(readAIWebsiteDraft(web, { ...authority, workspace: other.workspaceId, sub: other.userId }, permissionIds, source),
    AuthorizationAccessError);
  const edit = {
    ...source, expectedVersion: saved.version, expectedDraftVersion: saved.draftVersion, submissionId: randomUUID(),
    content: { thankYou: 'Edited thank-you copy' },
  };
  await assert.rejects(updateAIWebsiteDraft(web, authority, permissionIds, { ...edit, expectedDraftVersion: saved.draftVersion + 1 }),
    CaptureDraftConflictError);
  await assert.rejects(updateAIWebsiteDraft(web, authority, permissionIds.filter(id => id !== 'leadCapture.update'), edit), AuthorizationAccessError);
  const changed = await updateAIWebsiteDraft(web, authority, permissionIds, edit);
  assert.deepEqual(await updateAIWebsiteDraft(web, authority, permissionIds, edit), changed);
  await assert.rejects(updateAIWebsiteDraft(web, authority, permissionIds, { ...edit, name: 'Different submission' }), CaptureDraftConflictError);
  await assert.rejects(updateAIWebsiteDraft(web, authority, permissionIds, { ...edit, submissionId: randomUUID(), expectedDraftVersion: changed.draftVersion }),
    CaptureDraftConflictError);
  assert.deepEqual(await read(), {
    ...previous, version: changed.version, draftVersion: changed.draftVersion, content: { ...previous.content, ...edit.content },
  });
  assert.deepEqual((await draft()).configuration, { ...original, content: { ...original.content, ...edit.content } });
  for (const table of ['capturePublications', 'capturePublicationTransitions', 'captureSourceVersions', 'captureReceipts', 'intakeItems'])
    assert.equal(await db(table).where(source).first('id'), undefined);
  assert.deepEqual((await db('captureSourceEvents').where(source).select('kind')).map(row => row.kind), ['draft.saved', 'draft.saved']);

  const gmail = await createCaptureDraft(web, member, permissionIds, {
    name: create.name, workspaceId: member.workspaceId, requestId: randomUUID(),
    configuration: initialCaptureSetupConfiguration('gmail', { businessName: 'Synthetic', businessEmail: '', businessPhone: '' }),
  });
  await assert.rejects(readAIWebsiteDraft(web, authority, permissionIds, { sourceId: gmail.sourceId }), AuthorizationAccessError);
  assert.deepEqual((await searchAIWebsiteDrafts(web, authority, permissionIds, { q: '_%' })).rows.map(row => row.id), [saved.id]);

  await db.transaction(async trx => {
    await trx('captureSourceVersions').insert({
      ...source, workspaceId: member.workspaceId, id: randomUUID(), sourceType: 'website',
      configurationVersion: 1, definitionVersion: 1, workflowVersion: 1,
      configuration: JSON.stringify(original), approvedBy: member.userId, approvedAt: new Date(),
    });
    await trx('captureSources').where({ id: saved.id }).update({ status: 'active', approvedVersion: 1 });
    await trx('captureSourceDrafts').where(source).update({ baseApprovedVersion: 1 });
  });
  assert.deepEqual((await searchAIWebsiteDrafts(web, authority, permissionIds, { q: '_%' })).rows, []);
  await assert.rejects(read(), AuthorizationAccessError);
  await assert.rejects(updateAIWebsiteDraft(web, authority, permissionIds, {
    ...edit, submissionId: randomUUID(), expectedVersion: changed.version, expectedDraftVersion: changed.draftVersion,
  }), AuthorizationAccessError);
}

async function verifyPersonalVisitRange(member: { workspaceId: string; userId: string }) {
  const authority: AIReadAuthority = {
    workspace: member.workspaceId, sub: member.userId,
    grants: {
      'leads.read': 'workspace', 'jobs.read': 'assigned', 'calendar.read': 'own_assigned', 'calendar.visits.detail': 'enabled',
    },
  };
  const range = { from: '2030-03-08', to: '2030-03-14' };
  const { id: customerId, name: customerName } = await db('customers').where({ workspaceId: member.workspaceId }).first('id', 'name');
  async function jobVisit(scheduledDate: string | null, arrivalWindow: string | null, primaryOwnerId: string | null = null) {
    return db.transaction(async trx => {
      const id = randomUUID(), visitId = randomUUID();
      const [job] = await trx('jobs').insert({
        id, workspaceId: member.workspaceId, customerId, customerName, title: 'Calendar connector fixture',
        service: '', location: '', description: '', primaryOwnerId, createdBy: member.userId,
        status: scheduledDate ? 'scheduled' : 'needs-scheduling', scheduledDate, arrivalWindow,
      }).returning('jobNumber');
      await trx('calendarVisits').insert({ id: visitId, workspaceId: member.workspaceId, scheduledDate, arrivalWindow });
      await trx('calendarVisitRecords').insert({ id: randomUUID(), workspaceId: member.workspaceId, visitId, jobId: id });
      return { id, visitId, number: `J-${String(job.jobNumber).padStart(4, '0')}` };
    });
  }
  const owner = await jobVisit(range.from, null, member.userId);
  const team = await jobVisit(range.to, '08:00-10:00');
  await db('jobTeamMembers').insert({ workspaceId: member.workspaceId, jobId: team.id, userId: member.userId });
  await jobVisit('2030-03-07', null, member.userId);
  await jobVisit('2030-03-15', null, member.userId);
  await jobVisit(range.to, '08:00-10:00');
  await jobVisit(null, null, member.userId);
  const read = () => readAIJobVisitRange(web, authority, permissionIds, range);
  const window = await read();
  assert.deepEqual(window.visits, [
    { visitId: owner.visitId, date: range.from, arrivalWindow: null, jobNumber: owner.number },
    { visitId: team.visitId, date: range.to, arrivalWindow: '08:00-10:00', jobNumber: team.number },
  ]);
  assert.equal(window.hasMore, false);
  for (const permission of ['calendar.read', 'jobs.read'] as const)
    await assert.rejects(readAIJobVisitRange(web, authority, permissionIds.filter(id => id !== permission), range), AuthorizationAccessError);
  await assert.rejects(readAIJobVisitRange(web, {
    ...authority, grants: { ...authority.grants, 'calendar.visits.detail': undefined },
  }, permissionIds, range), AuthorizationAccessError);
  await assert.rejects(readAIJobVisitRange(web, authority, permissionIds, { ...range, to: '2030-03-15' }), /seven calendar days/);
  await db('jobTeamMembers').where({ workspaceId: member.workspaceId, jobId: team.id, userId: member.userId }).delete();
  assert.deepEqual((await read()).visits.map(visit => visit.visitId), [owner.visitId]);
  for (let index = 0; index < 25; index++) await jobVisit(range.to, null, member.userId);
  const capped = await read();
  assert.equal(capped.visits.length, 25);
  assert.equal(capped.hasMore, true);
  assert.equal(capped.visits[0].visitId, owner.visitId);
}

async function verifyWorkflowPause(
  member: { workspaceId: string; userId: string },
  other: { workspaceId: string; userId: string },
) {
  const authority: AIReadAuthority = {
    workspace: member.workspaceId, sub: member.userId,
    grants: { 'leads.read': 'workspace', 'workflows.read': 'enabled', 'workflows.detail': 'enabled', 'workflows.pause': 'enabled' },
  };
  const foreign = { ...authority, workspace: other.workspaceId, sub: other.userId };
  const workflow = { id: randomUUID(), workspaceId: member.workspaceId };
  const name = 'Connector pause fixture_%';
  await db('workflows').insert({
    ...workflow, name, rule: 'Fixture only', status: 'active',
    definition: JSON.stringify({ kind: 'assigned_lead_cold', recipient: 'Office', businessDays: 3, localTime: '09:00' }),
  });
  const step = { id: randomUUID(), workflowId: workflow.id, workspaceId: member.workspaceId };
  await db('workflowSteps').insert({ ...step, status: 'queued', dueAt: new Date(Date.now() + 86_400_000) });
  const input = { workflowId: workflow.id, expectedVersion: 1, submissionId: randomUUID() };
  const read = () => readAIWorkflow(web, authority, permissionIds, { workflowId: workflow.id });
  const pause = (raw: unknown) => pauseAIWorkflow(web, authority, permissionIds, raw);
  assert.deepEqual(await read(), { id: workflow.id, name, status: 'active', version: 1 });
  assert.deepEqual((await searchAIWorkflows(web, authority, permissionIds, { q: '_%' })).rows.map(row => row.id), [workflow.id]);
  assert.deepEqual((await searchAIWorkflows(web, foreign, permissionIds, { q: '_%' })).rows, []);
  await assert.rejects(pauseAIWorkflow(web, foreign, permissionIds, input), AuthorizationAccessError);
  await assert.rejects(pauseAIWorkflow(web, { ...authority, grants: { ...authority.grants, 'workflows.pause': undefined } }, permissionIds, input),
    AuthorizationAccessError);
  await assert.rejects(pause({ ...input, action: 'resume' }), /unrecognized/i);
  await assert.rejects(pause({ ...input, expectedVersion: 2 }), WorkflowConflictError);
  const [saved, replay] = await Promise.all([pause(input), pause(input)]);
  assert.deepEqual(replay, saved);
  assert.deepEqual(saved, { id: workflow.id, status: 'paused', version: 2 });
  assert.deepEqual(await read(), { ...saved, name });
  assert.equal((await db('workflowSteps').where(step).first('status')).status, 'held');
  assert.equal((await db('workflowLifecycleAudit').where({ workflowId: workflow.id, action: 'pause' })).length, 1);
  assert.equal((await db('workflowPauseReceipts').where({ workspaceId: member.workspaceId, workflowId: workflow.id })).length, 1);
  await assert.rejects(pause({ ...input, expectedVersion: 2 }), WorkflowConflictError);
  await assert.rejects(pause({ ...input, submissionId: randomUUID() }), WorkflowConflictError);
  await assert.rejects(pauseAIWorkflow(web, authority, permissionIds.filter(id => id !== 'workflows.manage'), input), AuthorizationAccessError);
}

async function verifyReportAndHomeCounts(
  member: { workspaceId: string; userId: string },
  other: { workspaceId: string; userId: string },
) {
  const workspaceId = member.workspaceId;
  const authority: AIReadAuthority = {
    workspace: workspaceId, sub: member.userId,
    grants: {
      'leads.read': 'workspace', 'leads.archive': 'workspace', 'leads.export': 'workspace',
      'reports.read': 'workspace', 'reports.leads.intake.detail': 'enabled', 'reports.leads.export': 'workspace',
      'home.intake.detail': 'enabled', 'intake.read': 'workspace',
    },
  };
  const foreign = { ...authority, workspace: other.workspaceId, sub: other.userId };
  const original = await db('workspaces').where({ id: workspaceId }).first('timezone');
  await db('workspaces').where({ id: workspaceId }).update({ timezone: 'America/New_York' });
  const lead = { name: 'Synthetic report fixture', email: '', phone: '', address: '', service: '',
    details: '', notes: '', source: 'website', stage: 'new', submissionHash: 'fixture' };
  const row = (createdAt: string, fields: object = {}) => ({
    ...lead, workspaceId, id: randomUUID(), submissionId: randomUUID(), createdBy: member.userId,
    ownerId: member.userId, createdAt, lastActivityAt: createdAt, ...fields,
  });
  const start = '2026-03-08T05:00:00Z';
  await db('leads').insert([
    row(start),
    row('2026-03-09T03:59:59Z', { ownerId: null }),
    row(start, { archivedAt: '2026-03-10T00:00:00Z', archivedBy: member.userId }),
    row('2026-03-08T04:59:59Z'),
    row('2026-03-09T04:00:00Z'),
    row(start, { stage: 'contacted' }),
    row(start, { source: 'phone' }),
    row(start, { workspaceId: other.workspaceId, createdBy: other.userId, ownerId: other.userId }),
  ]);
  const period = { from: '2026-03-08', to: '2026-03-08' }, stages = ['new'] as const, sources = ['website'] as const;
  const input = { period, stages, sources };
  const report = (actor = authority) => readAIFilteredLeadIntake(web, actor, permissionIds, input);
  const filters = { stages: [...stages], sources: [...sources], owners: [] };
  const native = await withWorkspaceAuthorization(web, member, permissionIds, false, (trx, context) =>
    readLeadReportInTransaction(trx, context, {
      workspaceId, view: 'intake', period, filters, currentFilters: filters, page: 1, pageSize: 25,
    }));
  assert.equal(native.view, 'intake');
  assert.deepEqual(await report(), {
    total: native.total, period, filters: { stages, sources }, scope: 'workspace', archiveVisibility: 'included',
  });
  assert.equal(native.total, 3);
  assert.equal((await report(foreign)).total, 1);
  assert.equal((await report({ ...authority, grants: { ...authority.grants, 'leads.archive': undefined } })).total, 2);
  assert.equal((await report({ ...authority, grants: { ...authority.grants, 'reports.read': 'assigned' } })).total, 2);
  await assert.rejects(readAIFilteredLeadIntake(web, authority, permissionIds, {
    ...input, period: { from: '2026-01-01', to: '2026-04-01' },
  }), /at most 90/);
  await assert.rejects(readAIFilteredLeadIntake(web, authority, permissionIds, {
    ...input, period: { from: '2099-01-01', to: '2099-01-01' },
  }), /no later than today/);
  await assert.rejects(readAIFilteredLeadIntake(web, authority, permissionIds.filter(id => id !== 'reports.read'), input), AuthorizationAccessError);
  const exportPolicy = { workspaceId, role: 'owner', permission: 'reports.export' };
  await assert.rejects(checkAILeadReportExport(web, authority, permissionIds), AuthorizationAccessError);
  await db('workspaceRolePolicies').insert({ ...exportPolicy, scope: 'enabled' });
  try {
    assert.equal((await checkAILeadReportExport(web, authority, permissionIds)).scope, 'workspace');
    assert.equal((await checkAILeadReportExport(web, {
      ...authority, grants: { ...authority.grants, 'reports.leads.export': 'assigned' },
    }, permissionIds)).scope, 'assigned');
    await assert.rejects(checkAILeadReportExport(web, authority, permissionIds.filter(id => id !== 'leads.export')), AuthorizationAccessError);
    await assert.rejects(checkAILeadReportExport(web, {
      ...authority, grants: { ...authority.grants, 'reports.leads.export': undefined },
    }, permissionIds), AuthorizationAccessError);
  } finally {
    await db('workspaceRolePolicies').where(exportPolicy).delete();
    await db('workspaces').where({ id: workspaceId }).update({ timezone: original.timezone });
  }

  const sourceId = randomUUID();
  const configuration = initialCaptureSetupConfiguration('gmail', { businessName: 'Synthetic Home fixture', businessEmail: '', businessPhone: '' });
  await db.transaction(async trx => {
    await trx('captureSources').insert({ id: sourceId, workspaceId, name: 'Synthetic Home source', type: 'gmail',
      status: 'archived', version: 1, approvedVersion: 1 });
    const versions = { definitionVersion: 1, workflowVersion: 1 };
    await trx('captureSourceVersions').insert({ id: randomUUID(), workspaceId, sourceId, sourceType: 'gmail',
      configurationVersion: 1, ...versions, configuration: JSON.stringify(configuration), approvedBy: member.userId, approvedAt: new Date() });
    for (const { status, flags } of [
      { status: 'awaiting', flags: ['uncertain'] }, { status: 'awaiting', flags: [] }, { status: 'dismissed', flags: ['uncertain'] },
    ]) {
      const receiptId = randomUUID();
      await trx('captureReceipts').insert({ id: receiptId, workspaceId, sourceId, sourceType: 'gmail',
        configurationVersion: 1, ...versions, dedupeKey: receiptId, inputHash: 'a'.repeat(64), admission: 'review',
        connectionId: randomUUID(), messageId: receiptId, evidence: JSON.stringify({ schemaVersion: 1, type: 'gmail' }),
        originalAnswers: JSON.stringify({}), receivedAt: new Date() });
      await trx('intakeItems').insert({ id: randomUUID(), workspaceId, sourceId, receiptId, version: 1, ...versions,
        status, answers: JSON.stringify({}), flags: JSON.stringify(flags) });
    }
  });
  const home = await withWorkspaceAuthorization(web, member, permissionIds, false, listHomeIntakeInTransaction);
  assert.deepEqual([home.total, home.flaggedTotal], [2, 1]);
  assert.deepEqual(await readAIHomeIntakeCounts(web, authority, permissionIds), { total: home.total, flaggedTotal: home.flaggedTotal });
  assert.deepEqual(await readAIHomeIntakeCounts(web, foreign, permissionIds), { total: 0, flaggedTotal: 0 });
  for (const permission of ['home.access', 'intake.read'] as const)
    await assert.rejects(readAIHomeIntakeCounts(web, authority, permissionIds.filter(id => id !== permission)), AuthorizationAccessError);
}

async function verifyIntegrationSetupStatus(
  member: { workspaceId: string; userId: string },
  other: { workspaceId: string; userId: string },
) {
  const authority: AIReadAuthority = {
    workspace: member.workspaceId, sub: member.userId,
    grants: { 'leads.read': 'workspace', 'integrations.read': 'enabled', 'integrations.setup.detail': 'enabled' },
  };
  const foreign = { ...authority, workspace: other.workspaceId, sub: other.userId };
  const read = (provider: string, actor = authority) => readAIIntegrationSetupStatus(web, actor, permissionIds, { provider });
  const settings = {
    BETTER_AUTH_URL: 'https://fixture.example.test',
    GOOGLE_CALENDAR_ENABLED: 'true',
    GOOGLE_CALENDAR_CLIENT_ID: 'fixture.apps.googleusercontent.com',
    GOOGLE_CALENDAR_CLIENT_SECRET: 'fixture-only',
    GOOGLE_CALENDAR_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
    QUICKBOOKS_EXPORT_ENABLED: 'true',
  };
  const priorEnv = Object.entries(settings).map(([key, value]) => {
    const previous = process.env[key];
    process.env[key] = value;
    return [key, previous] as const;
  });
  try {
    await assert.rejects(read('slack'), /Invalid option/);
    await assert.rejects(readAIIntegrationSetupStatus(web, authority, permissionIds, {
      provider: 'quickbooks', workspaceId: other.workspaceId,
    }), /unrecognized/i);
    await assert.rejects(read('quickbooks', {
      ...authority, grants: { ...authority.grants, 'integrations.setup.detail': undefined },
    }), AuthorizationAccessError);
    await assert.rejects(readAIIntegrationSetupStatus(web, authority, permissionIds.filter(id => id !== 'integrations.read'),
      { provider: 'google-calendar' }), AuthorizationAccessError);

    assert.deepEqual(await read('google-calendar'), { provider: 'google-calendar', status: 'disconnected' });
    assert.equal((await read('google-calendar', foreign)).status, 'paid-plan-required');
    const google = { workspaceId: member.workspaceId };
    await db('workspaceGoogleCalendars').insert({ ...google, revision: randomUUID(), credential: 'inert-fixture' });
    assert.equal((await read('google-calendar')).status, 'incomplete');
    await db('workspaceGoogleCalendars').where(google).update({ calendarId: 'synthetic-destination' });
    assert.equal((await read('google-calendar')).status, 'disabled');
    await db('workspaceGoogleCalendars').where(google).update({ enabled: true });
    assert.deepEqual(await read('google-calendar'), { provider: 'google-calendar', status: 'enabled' });
    assert.equal((await read('google-calendar', foreign)).status, 'paid-plan-required');
    await db('workspaceGoogleCalendars').insert({
      workspaceId: other.workspaceId, revision: randomUUID(), credential: 'inert-fixture', enabled: true, calendarId: 'other-destination',
    });
    assert.equal((await read('google-calendar', foreign)).status, 'paused-by-plan');
    process.env.GOOGLE_CALENDAR_ENABLED = 'false';
    assert.equal((await read('google-calendar')).status, 'coming-soon');

    assert.equal((await read('quickbooks')).status, 'coming-soon');
    const staffId = randomUUID(), now = new Date();
    await db('staffUsers').withSchema('admin').insert({
      id: staffId, name: 'Synthetic feature flag owner', email: `${staffId}@example.test`, createdAt: now, updatedAt: now,
    });
    await db('featureFlagOverrides').withSchema('admin').insert({
      flagId: 'integrations.quickbooks.enabled', targetType: 'workspace', targetId: member.workspaceId,
      enabled: true, reason: 'Disposable integration rehearsal fixture', updatedBy: staffId,
    });
    assert.deepEqual(await read('quickbooks'), { provider: 'quickbooks', status: 'disabled' });
    await db('workspaceQuickBooksSettings').insert([
      { workspaceId: member.workspaceId, enabled: true },
      { workspaceId: other.workspaceId, enabled: true },
    ]);
    assert.equal((await read('quickbooks')).status, 'enabled');
    assert.equal((await read('quickbooks', foreign)).status, 'paused-by-plan');
    await db('featureFlagOverrides').withSchema('admin').where({ flagId: 'integrations.quickbooks.enabled',
      targetType: 'workspace', targetId: member.workspaceId }).update({ enabled: false });
    assert.equal((await read('quickbooks')).status, 'coming-soon');
    process.env.QUICKBOOKS_EXPORT_ENABLED = 'false';
    assert.equal((await read('quickbooks', foreign)).status, 'coming-soon');
    assert.equal((await db('invoiceQuickBooksExports').where({ workspaceId: member.workspaceId })).length, 0);
  } finally {
    for (const [key, value] of priorEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function verifyFieldOperations(member: { workspaceId: string; userId: string }, teammate: { userId: string }) {
  const workspaceId = member.workspaceId;
  const actor: AIReadAuthority = { workspace: workspaceId, sub: member.userId, grants: {
    'leads.read': 'workspace', 'customers.read': 'workspace', 'jobs.read': 'workspace', 'jobs.create': 'workspace',
    'jobs.assign': 'workspace', 'jobs.schedule.update': 'workspace', 'jobs.status.update': 'workspace', 'jobs.complete': 'workspace',
    'calendar.read': 'workspace', 'calendar.field.detail': 'workspace', 'calendar.field.schedule': 'workspace',
    'workorders.read': 'workspace', 'workorders.create': 'enabled', 'workorders.assign': 'workspace',
    'workorders.schedule.update': 'workspace', 'workorders.issue': 'workspace',
    'workorders.progress': 'workspace', 'workorders.complete': 'workspace',
  } };
  const prepare = (operation: object) => prepareAIFieldOperation(web, actor, permissionIds, { operation });
  const confirm = (reviewId: string) => confirmAIFieldOperation(web, actor, permissionIds, { reviewId, confirmation: 'confirm' });
  const review = async (operation: object) => {
    const result = await prepare(operation);
    assert.equal(result.state, 'review', 'expected direct review');
    return result.reviewId;
  };
  const save = async (operation: object) => {
    const result = await confirm(await review(operation));
    assert.equal(result.state, 'saved');
    return result;
  };
  const create = { action: 'create_job', customerNumber: 'CU-0001', title: 'Synthetic field operations', service: '',
    postalCode: '10001', primaryOwnerId: member.userId };
  const customer = await createCustomer(web, member, permissionIds, {
    workspaceId, submissionId: randomUUID(), values: {
      name: 'Field marketing fixture', type: 'person', companyName: '', email: 'marketing-fixture@example.test',
      phone: '', location: '', internalNotes: '', ownerId: '',
    },
  });
  const { customerNumber } = await db('customers').where({ workspaceId, id: customer.customerId }).first('customerNumber');
  const marketing = { ...create, customerNumber: `CU-${customerNumber}` };
  const pendingMarketing = await review(marketing);
  await db('workspaceMailchimpConnections').insert({
    workspaceId, revision: randomUUID(), credential: 'inert-fixture', accountId: 'fixture-account', accountName: 'Fixture',
    enabled: true, audienceId: 'fixture-list', audienceName: 'Fixture List', trigger: 'first-job-created',
  });
  assert.equal((await confirm(pendingMarketing)).state, 'handoff');
  assert.equal((await db('jobs').where({ workspaceId, customerId: customer.customerId })).length, 0);
  await db('workspaceMailchimpConnections').where({ workspaceId }).delete();
  const creation = await review(create);
  const [job, replay] = await Promise.all([confirm(creation), confirm(creation)]);
  assert.equal(job.state, 'saved');
  assert.deepEqual(job, replay);
  assert.equal(job.version, 1);
  const assignment = { action: 'assign_job', jobId: job.id, primaryOwnerId: teammate.userId, teamUserIds: [] };
  const stale = await review(assignment);
  await save({ action: 'set_job_deadline', jobId: job.id, completionDeadline: '2030-04-01' });
  await assert.rejects(confirm(stale), /changed/i);
  await save(assignment);
  const visit = await db('calendarVisitRecords').where({ workspaceId, jobId: job.id }).whereNull('endedAt').first('visitId');
  assert.ok(visit);
  assert.equal((await readAIFieldVisit(web, actor, permissionIds, { visitId: visit.visitId })).date, null);
  assert.ok((await listAIUnscheduledVisits(web, actor, permissionIds, { date: '2030-03-01' })).rows.length);
  assert.equal((await prepare({ action: 'schedule_visit', visitId: visit.visitId, scheduledDate: null })).state, 'handoff');
  await save({ action: 'schedule_visit', visitId: visit.visitId, scheduledDate: '2030-03-01', arrivalWindow: '08:00-10:00' });
  assert.equal((await readAIFieldVisit(web, actor, permissionIds, { visitId: visit.visitId })).date, '2030-03-01');
  const reschedule = { action: 'schedule_visit', visitId: visit.visitId, scheduledDate: '2030-03-02' };
  const priorReview = await review(reschedule);
  await db('workspaceSlackConnections').insert({
    workspaceId, revision: randomUUID(), credential: 'inert-fixture', teamName: 'Fixture Slack', channelId: 'fixture-channel',
    channelName: 'fixtures', enabled: true, alertKinds: JSON.stringify(['visit-changed']),
  });
  assert.equal((await confirm(priorReview)).state, 'handoff');
  assert.equal((await readAIFieldVisit(web, actor, permissionIds, { visitId: visit.visitId })).date, '2030-03-01');
  assert.equal((await db('slackIntegrationDeliveries').where({ workspaceId, kind: 'visit-changed' })).length, 0);
  await db('workspaceSlackConnections').where({ workspaceId }).delete();
  await save(reschedule);
  assert.equal((await readAIFieldVisit(web, actor, permissionIds, { visitId: visit.visitId })).arrivalWindow, '08:00-10:00');
  const { jobNumber } = await db('jobs').where({ workspaceId, id: job.id }).first('jobNumber');
  const order = await createAIWorkOrderDraft(web, actor, permissionIds, {
    jobNumber: `J-${String(jobNumber).padStart(4, '0')}`, title: 'Synthetic field Work Order', submissionId: randomUUID(),
  });
  await save({ action: 'assign_work_order', workOrderId: order.id, assigneeId: teammate.userId, crewIds: [] });
  await save({ action: 'advance_work_order', workOrderId: order.id, to: 'issued' });
  await save({ action: 'advance_work_order', workOrderId: order.id, to: 'in-progress' });
  const taskId = randomUUID();
  await db('workOrderTasks').insert({ id: taskId, workspaceId, workOrderId: order.id, position: 1, label: 'Verify fixture', required: true });
  const completion = { action: 'complete_work_order', workOrderId: order.id, summary: 'Synthetic work complete' };
  assert.equal((await prepare(completion)).state, 'handoff');
  assert.equal((await readAIFieldTasks(web, actor, permissionIds, { workOrderId: order.id })).tasks[0].id, taskId);
  await save({ action: 'check_work_order_task', workOrderId: order.id, taskId, done: true });
  const preparedCompletion = await review(completion);
  await db('workspaces').where({ id: workspaceId }).update({ workOrderSignoffRequired: true });
  assert.equal((await confirm(preparedCompletion)).state, 'handoff');
  assert.equal((await db('workOrders').where({ id: order.id }).first('status')).status, 'in-progress');
  await db('workspaces').where({ id: workspaceId }).update({ workOrderSignoffRequired: false });
  const workflow = { id: randomUUID(), workspaceId };
  await db('workflows').insert({
    ...workflow, name: 'Field review customer schedule fixture', rule: 'Fixture only', status: 'paused',
    definition: JSON.stringify({ kind: 'customer_schedule_change', quietMinutes: 5, maxBurstMinutes: 15,
      recipientId: member.userId, recipientName: 'Fixture owner', timezone: 'UTC', notifications: { inApp: false, email: true } }),
  });
  const guarded = await confirm(preparedCompletion);
  assert.equal(guarded.state, 'handoff');
  assert.match(guarded.reason, /customer workflow/i);
  await db('workflows').where(workflow).delete();
  await save(completion);
  await save({ action: 'change_job_status', jobId: job.id, to: 'completed' });
  assert.equal((await db('jobs').where({ id: job.id }).first('status')).status, 'completed');
  assert.equal((await db('workOrders').where({ id: order.id }).first('status')).status, 'completed');
  assert.ok(await db('workOrderNotifications').where({ workspaceId, workOrderId: order.id, event: 'issued', userId: teammate.userId }).first('id'));
  assert.equal((await db('jobOperations').where({ workspaceId, submissionId: creation })).length, 1);
}

async function verifyInvoiceDraftOperations(
  member: { workspaceId: string; userId: string },
  other: { workspaceId: string; userId: string },
) {
  const authority: AIReadAuthority = {
    workspace: member.workspaceId, sub: member.userId, grants: {
      'leads.read': 'workspace', 'customers.read': 'workspace', 'invoices.read': 'workspace',
      'invoices.draft.detail': 'workspace', 'invoices.create': 'workspace', 'invoices.update': 'workspace',
      'invoices.issued.detail': 'workspace',
      'invoices.action.handoff': 'workspace',
    },
  };
  const command = { customerNumber: 'CU-0001', submissionId: randomUUID(), fields: {
    details: { name: 'Synthetic invoice draft' },
    items: [{ description: 'Service', quantity: '2', unitPrice: '25.00', included: false, taxable: false }],
  } };
  const save = (input: unknown) => createAIInvoiceDraft(web, authority, permissionIds, input);
  const invoice = await save(command);
  assert.deepEqual(await save(command), invoice);
  await assert.rejects(save({ ...command, fields: { details: { name: 'Different request' } } }), InvoiceDraftConflictError);
  const read = () => readAIInvoiceDraft(web, authority, permissionIds, { invoiceId: invoice.id });
  const orig = await read();
  assert.equal(orig.recipientName, 'Cedar Shop');
  assert.equal(orig.totalCents, 5000);
  assert.equal('paymentLink' in orig, false);
  const matches = await searchAIInvoiceDrafts(web, authority, permissionIds, { search: 'synthetic invoice' });
  assert.deepEqual(matches.rows.map((row) => row.id), [invoice.id]);
  await assert.rejects(readAIInvoiceDraft(web, { ...authority, workspace: other.workspaceId, sub: other.userId },
    permissionIds, { invoiceId: invoice.id }), AuthorizationAccessError);
  const item = await db('invoice_items').where({ invoiceId: invoice.id }).first('id');
  const edit = {
    invoiceId: invoice.id, expectedVersion: invoice.version, submissionId: randomUUID(),
    fields: { scope: 'Updated test scope', terms: { dueDate: '2027-01-31' } },
  };
  const patch = (input: unknown) => updateAIInvoiceDraft(web, authority, permissionIds, input);
  assert.throws(() => patch({ ...edit, fields: { paymentLink: 'https://example.test/' } }), /unrecognized/i);
  await assert.rejects(updateAIInvoiceDraft(web, authority, permissionIds.filter((key) => key !== 'invoices.update'), edit),
    AuthorizationAccessError);
  const [first, retry] = await Promise.all([patch(edit), patch(edit)]);
  assert.deepEqual(first, retry);
  assert.equal(first.version, 2);
  assert.equal((await db('invoice_items').where({ invoiceId: invoice.id }).first('id')).id, item.id);
  assert.deepEqual(await read(), { ...orig, version: 2, scope: edit.fields.scope, terms: { ...orig.terms, ...edit.fields.terms } });
  await assert.rejects(patch({ ...edit, submissionId: randomUUID() }), InvoiceDraftConflictError);
  await assert.rejects(patch({ ...edit, fields: { scope: 'Different request' } }), InvoiceDraftConflictError);
  await assert.rejects(save({ ...command, submissionId: edit.submissionId }), InvoiceDraftConflictError);
  await assert.rejects(patch({ ...edit, submissionId: command.submissionId, expectedVersion: 2 }), InvoiceDraftConflictError);
  assert.deepEqual((await searchAIIssuedInvoices(web, authority, permissionIds, { search: 'synthetic invoice' })).rows, []);
  await patch({ invoiceId: invoice.id, expectedVersion: first.version, submissionId: randomUUID(), fields: {
    details: { recipientEmail: 'invoice@example.test', serviceAddress: '12 Fixture Street' },
    terms: { dueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10) },
  } });
  const issuanceQuery = { workspaceId: member.workspaceId, invoiceId: invoice.id };
  const reviewed = await readInvoiceIssuanceReview(web, member, permissionIds, issuanceQuery);
  assert.ok(reviewed.reviewHash, reviewed.issues.join(' '));
  const eligibility = (operation: unknown, permissions: readonly PermissionId[] = permissionIds) =>
    reviewAIInvoiceAction(web, authority, permissions, { operation });
  const issueArgs = { invoiceId: invoice.id, action: 'issue' };
  const invoiceEffects = ['invoiceIssuances', 'invoicePaymentEvents', 'invoiceVoids', 'invoicePublicLinks', 'invoiceDeliveries'];
  const effectCounts = () => Promise.all(invoiceEffects.map(table =>
    db(table).where({ workspaceId: member.workspaceId, invoiceId: invoice.id }).count('* as count').first()));
  const unissued = await effectCounts();
  assert.deepEqual(await eligibility(issueArgs), {
    action: 'issue', id: invoice.id, status: 'draft', version: reviewed.version, dueDate: reviewed.dueDate, totalCents: 5000,
    currency: 'USD', effect: 'Issuing assigns the invoice number and freezes the invoice. In SalesMora, you can also choose to send it or set up Square checkout when available.',
    path: `/invoices/${invoice.id}/review`,
  });
  await assert.rejects(eligibility(issueArgs, permissionIds.filter(key => key !== 'invoices.issue')), AuthorizationAccessError);
  await assert.rejects(reviewAIInvoiceAction(web, { ...authority, workspace: other.workspaceId, sub: other.userId },
    permissionIds, { operation: issueArgs }), AuthorizationAccessError);
  assert.deepEqual(await effectCounts(), unissued);
  const issued = await issueInvoice(web, member, permissionIds, {
    ...issuanceQuery, expectedVersion: reviewed.version, reviewHash: reviewed.reviewHash, submissionId: randomUUID(),
  });
  const issuedArgs = { invoiceNumber: issued.number };
  const beforeReviews = await effectCounts();
  for (const [action, page] of [['record_payment', 'payment'], ['void', 'void']]) {
    const summary = await eligibility({ ...issuedArgs, action });
    assert.equal(summary.path, `/invoices/${invoice.id}/${page}`);
    assert.equal('number' in summary && summary.number, issued.number);
    assert.equal(summary.totalCents, 5000);
    for (const privateField of ['currentPaymentId', 'customerName', 'history', 'snapshotHash', 'paymentDate'])
      assert.equal(privateField in summary, false);
  }
  await assert.rejects(eligibility({ ...issuedArgs, action: 'reverse_payment' }), AuthorizationAccessError);
  await assert.rejects(eligibility({ ...issuedArgs, action: 'void' }, permissionIds.filter(key => key !== 'invoices.void')), AuthorizationAccessError);
  assert.deepEqual(await effectCounts(), beforeReviews);
  const payment = await readInvoicePayment(web, member, permissionIds, issuanceQuery);
  const deliveryFlag = db.withSchema('admin').table('featureFlags').where({ id: 'invoice.sharing.enabled' });
  const previousFlag = (await deliveryFlag.clone().first('enabled')).enabled;
  const mailEnv = { BETTER_AUTH_URL: 'http://127.0.0.1:3000', EMAIL_PROVIDER: 'mailpit', INVOICE_EMAIL_ENABLED: 'true' };
  const previousMailEnv = Object.keys(mailEnv).map(key => [key, process.env[key]] as const);
  try {
    Object.assign(process.env, mailEnv);
    await deliveryFlag.clone().update({ enabled: true });
    const send = { ...issuedArgs, action: 'send' };
    const resend = { ...issuedArgs, action: 'resend' };
    const deliveryReview = await eligibility(send);
    assert.equal(deliveryReview.path, `/invoices/${invoice.id}/review`);
    for (const field of ['recipientEmail', 'publicLinkPath', 'snapshotHash'])
      assert.equal(field in deliveryReview, false);
    await assert.rejects(eligibility(resend), AuthorizationAccessError);
    await assert.rejects(eligibility(send, permissionIds.filter(key => key !== 'invoices.send')), AuthorizationAccessError);
    assert.deepEqual(await effectCounts(), beforeReviews);
    const queued = await createInvoiceDelivery(web, member, permissionIds, {
      ...issuanceQuery, expectedSnapshotHash: payment.snapshotHash, recipientEmail: 'invoice@example.test', submissionId: randomUUID(),
    });
    assert.equal(queued.state, 'queued');
    await assert.rejects(eligibility(send), AuthorizationAccessError);
    assert.deepEqual(await processInvoiceEmails(db, ['invoices.read', 'invoices.send'], async () =>
      ({ providerMessageId: 'fixture-invoice-receipt' })), { sent: 1, retryPending: 0, failed: 0 });
    const sentEffects = await effectCounts();
    assert.equal((await eligibility(resend)).path, deliveryReview.path);
    assert.deepEqual(await effectCounts(), sentEffects);
  } finally {
    await deliveryFlag.clone().update({ enabled: previousFlag });
    for (const [key, value] of previousMailEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  await mutateInvoicePayment(web, member, permissionIds, {
    ...issuanceQuery, expectedSnapshotHash: payment.snapshotHash, action: 'record', paymentDate: payment.defaultPaymentDate,
  });
  const paidEffects = await effectCounts();
  for (const action of ['correct_payment', 'reverse_payment'])
    assert.equal((await eligibility({ ...issuedArgs, action })).path, `/invoices/${invoice.id}/payment`);
  for (const action of ['record_payment', 'void'])
    await assert.rejects(eligibility({ ...issuedArgs, action }), AuthorizationAccessError);
  assert.deepEqual(await effectCounts(), paidEffects);
  assert.deepEqual((await searchAIIssuedInvoices(web, authority, permissionIds, { search: issued.number })).rows.map(row => row.id), [invoice.id]);
  const detail = await readAIIssuedInvoice(web, authority, permissionIds, issuedArgs);
  assert.equal(detail.id, invoice.id);
  assert.equal(detail.items.length, 1);
  assert.equal(detail.totalCents, 5000);
  assert.equal('paymentLink' in detail, false);
  await assert.rejects(readAIIssuedInvoice(web, { ...authority, workspace: other.workspaceId, sub: other.userId }, permissionIds, issuedArgs),
    AuthorizationAccessError);
}

async function verifyWorkOrderDraftOperations(member: { workspaceId: string; userId: string }) {
  const authority: AIReadAuthority = {
    workspace: member.workspaceId, sub: member.userId, grants: {
      'leads.read': 'workspace', 'jobs.read': 'workspace', 'workorders.read': 'workspace',
      'workorders.draft.detail': 'workspace', 'workorders.create': 'enabled', 'workorders.update': 'workspace',
      'workorders.operational.detail': 'workspace',
    },
  };
  const job = await db('jobs').where({ workspaceId: member.workspaceId }).first('id', 'jobNumber', 'primaryOwnerId');
  const command = { jobNumber: `J-${job.jobNumber}`, title: 'Blank draft fixture', submissionId: randomUUID() };
  const create = (raw: unknown) => createAIWorkOrderDraft(web, authority, permissionIds, raw);
  assert.throws(() => create({ ...command, visit: { kind: 'separate' } }), /unrecognized/i);
  await assert.rejects(createAIWorkOrderDraft(web, { ...authority, grants: { ...authority.grants, 'jobs.read': 'assigned' } },
    permissionIds, command), AuthorizationAccessError);
  const draft = await create(command);
  const orderArgs = { workOrderNumber: draft.number };
  assert.deepEqual((await searchAIWorkOrders(web, authority, permissionIds, { search: draft.number })).rows, []);
  await assert.rejects(readAIOperationalWorkOrder(web, authority, permissionIds, orderArgs), AuthorizationAccessError);
  assert.deepEqual(await create(command), draft);
  await assert.rejects(create({ ...command, title: 'Changed retry' }), WorkOrderConflictError);
  const lookup = () => readAIWorkOrderDraft(web, authority, permissionIds, { workOrderNumber: draft.number });
  assert.deepEqual(await lookup(), { ...draft, title: command.title, instructions: '', safetyNotes: '' });
  const { primaryAssigneeId, scheduledDate } = await db('workOrders').where({ id: draft.id }).first();
  assert.equal(primaryAssigneeId, null);
  assert.equal(scheduledDate, null);
  const edit = {
    workOrderId: draft.id, expectedVersion: draft.version, submissionId: randomUUID(),
    instructions: 'Synthetic draft instructions', safetyNotes: 'Synthetic safety notes',
  };
  const patch = (raw: unknown) => updateAIWorkOrderDraft(web, authority, permissionIds, raw);
  assert.throws(() => patch({ ...edit, accessNotes: 'Out of scope' }), /unrecognized/i);
  await assert.rejects(updateAIWorkOrderDraft(web, authority, permissionIds.filter((key) => key !== 'workorders.update'), edit),
    AuthorizationAccessError);
  const changed = await patch(edit);
  assert.deepEqual(await patch(edit), changed);
  assert.equal(changed.version, 2);
  assert.equal((await lookup()).instructions, edit.instructions);
  await assert.rejects(patch({ ...edit, submissionId: randomUUID() }), WorkOrderConflictError);
  assert.equal(await db('workOrderNotifications').where({ workOrderId: draft.id }).first('id'), undefined);
  const visit = await db('calendarVisitRecords as r').join('calendarVisits as v', 'v.id', 'r.visitId')
    .where('r.workOrderId', draft.id).first('v.scheduledDate', 'v.arrivalWindow');
  assert.deepEqual(visit, { scheduledDate: null, arrivalWindow: null });
  await db('workOrders').where({ id: draft.id }).update({ status: 'issued', issuedAt: db.fn.now() });
  const assigned: AIReadAuthority = { ...authority, grants: { ...authority.grants, 'workorders.operational.detail': 'assigned_job' } };
  const withoutJobs = permissionIds.filter(key => key !== 'jobs.read');
  await db('jobs').where({ id: job.id }).update({ primaryOwnerId: member.userId });
  assert.equal((await readAIOperationalWorkOrder(web, assigned, permissionIds, orderArgs)).id, draft.id);
  assert.deepEqual((await searchAIWorkOrders(web, assigned, withoutJobs, { search: draft.number })).rows, []);
  await assert.rejects(readAIOperationalWorkOrder(web, assigned, withoutJobs, orderArgs), AuthorizationAccessError);
  await db('jobs').where({ id: job.id }).update({ primaryOwnerId: job.primaryOwnerId });
  await db('workOrders').where({ id: draft.id }).update({ primaryAssigneeId: member.userId });
  assert.deepEqual((await searchAIWorkOrders(web, assigned, withoutJobs, { search: draft.number, status: 'issued' }))
    .rows.map(row => row.id), [draft.id]);
  const order = await readAIOperationalWorkOrder(web, assigned, permissionIds, orderArgs);
  assert.equal(order.instructions, edit.instructions);
  assert.equal(order.safetyNotes, edit.safetyNotes);
  assert.equal('accessNotes' in order, false);
  await assert.rejects(lookup(), AuthorizationAccessError);
  await assert.rejects(patch({ ...edit, expectedVersion: 2, submissionId: randomUUID() }), AuthorizationAccessError);
}

async function verifyEstimateDraftOperations(
  member: { workspaceId: string; userId: string },
  other: { workspaceId: string; userId: string },
) {
  const grants: AIReadAuthority['grants'] = {
    'leads.read': 'workspace', 'jobs.read': 'workspace', 'customers.read': 'workspace',
    'estimates.read': 'workspace', 'estimates.draft.detail': 'workspace',
    'estimates.create': 'workspace', 'estimates.update': 'workspace',
    'estimates.revision.draft': 'workspace',
    'estimates.search': 'workspace', 'estimates.history': 'workspace', 'estimates.archive': 'workspace',
    'estimates.action.handoff': 'workspace',
    'invoices.read': 'workspace', 'invoices.conversion.handoff': 'workspace',
  };
  const authority = { workspace: member.workspaceId, sub: member.userId, grants };
  const create = (actor: AIReadAuthority, raw: unknown) => createAIEstimateDraft(web, actor, permissionIds, raw);
  const update = (actor: AIReadAuthority, raw: unknown) => updateAIEstimateDraft(web, actor, permissionIds, raw);
  const read = (actor: AIReadAuthority, estimateNumber: string) => readAIEstimateDraft(web, actor, permissionIds, { estimateNumber });
  const command = {
    parentType: 'customer', parentNumber: 'CU-0001', submissionId: randomUUID(),
    fields: { details: { name: 'Estimate draft fixture' }, items: [
      { description: 'Synthetic service', quantity: '1', unitPrice: '125.00', taxable: false, included: false },
    ] },
  };
  const saved = await create(authority, command);
  assert.deepEqual(await create(authority, command), saved);
  const detail = await read(authority, saved.number);
  assert.equal(detail.id, saved.id);
  assert.equal(detail.totalCents, 12500);
  assert.equal(detail.recipientName, 'Cedar Shop');
  assert.equal('paymentLink' in detail, false);
  const foreign = await create({ workspace: other.workspaceId, sub: other.userId, grants },
    { ...command, fields: { details: { name: 'Other workspace draft' } } });
  assert.equal(saved.number, foreign.number);
  const edit = { estimateId: saved.id, expectedVersion: 1, submissionId: randomUUID(), fields: { scope: 'New draft scope' } };
  await assert.rejects(update(authority, { ...edit, estimateId: foreign.id }), AuthorizationAccessError);
  await assert.rejects(update({ ...authority, grants: { ...grants, 'estimates.update': undefined } }, edit), AuthorizationAccessError);
  await assert.rejects(updateAIEstimateDraft(web, authority, permissionIds.filter((key) => key !== 'estimates.update'), edit),
    AuthorizationAccessError);
  const item = await db('estimate_items').where({ estimateId: saved.id }).first('id');
  const [edited, retry] = await Promise.all([update(authority, edit), update(authority, edit)]);
  assert.deepEqual(retry, edited);
  assert.equal(edited.version, 2);
  assert.equal((await db('estimate_items').where({ estimateId: saved.id }).first('id')).id, item.id);
  assert.equal((await read(authority, saved.number)).scope, edit.fields.scope);
  await assert.rejects(update(authority, { ...edit, submissionId: randomUUID() }), EstimateDraftConflictError);
  await assert.rejects(update(authority, { ...edit, fields: { scope: 'Different request' } }), EstimateDraftConflictError);
  const scoped = { ...authority, grants: {
    ...grants, 'estimates.draft.detail': 'assigned_job', 'estimates.create': 'assigned_job', 'estimates.update': 'assigned_job',
  } } as const;
  await assert.rejects(read(scoped, saved.number), AuthorizationAccessError);
  await assert.rejects(update(scoped, edit), AuthorizationAccessError);
  await assert.rejects(create(scoped, command), AuthorizationAccessError);
  const customer = await db('customers').where({ workspaceId: member.workspaceId, customerNumber: 1 }).first('id', 'name');
  const jobId = randomUUID();
  const [job] = await db('jobs').insert({
    id: jobId, workspaceId: member.workspaceId, customerId: customer.id, customerName: customer.name,
    title: 'Assigned fixture job', service: '', location: '', description: '',
    primaryOwnerId: member.userId, createdBy: member.userId,
  }).returning('jobNumber');
  const jobDraft = await create(scoped, {
    ...command, parentType: 'job', parentNumber: `J-${job.jobNumber}`, submissionId: randomUUID(),
    fields: { ...command.fields, details: {
      name: 'Synthetic estimate revision source', recipientName: 'Synthetic recipient',
      recipientEmail: 'estimate-revision@example.test', serviceAddress: '12 Test Street',
    } },
  });
  assert.equal((await read(scoped, jobDraft.number)).id, jobDraft.id);
  const business = await readEstimateBusinessProfile(web, member, permissionIds);
  await saveEstimateBusinessProfile(web, member, permissionIds, {
    workspaceId: member.workspaceId, expectedVersion: business.record.version,
    profile: { ...business.record.profile, name: 'Synthetic revision business', address: '1 Fixture Avenue',
      phone: '555-0100', email: 'estimates@example.test' },
  });
  const sharing = await readEstimateSharingReview(web, member, permissionIds, jobDraft.id);
  const scopedHandoff = { ...scoped, grants: { ...scoped.grants, 'estimates.action.handoff': 'assigned_job' } } as const;
  const reviewArgs = { estimateNumber: jobDraft.number, revision: 1 };
  const estimateReview = (action: string, actor: AIReadAuthority = scopedHandoff, permissions: readonly PermissionId[] = permissionIds) =>
    reviewAIEstimateAction(web, actor, permissions, { ...reviewArgs, action });
  const estimateEffects = ['estimate_snapshots', 'estimate_share_tokens', 'estimate_deliveries', 'estimate_decisions', 'estimate_operation_receipts'];
  const effectCounts = () => Promise.all(estimateEffects.map(table =>
    db(table).where({ workspaceId: member.workspaceId, estimateId: jobDraft.id }).count('* as count').first()));
  const draftEffects = await effectCounts();
  for (const action of ['share', 'publish']) {
    const result = await estimateReview(action);
    assert.equal(result.path, `/estimates/${jobDraft.id}`);
    assert.equal(result.version, jobDraft.version);
    assert.equal(result.totalCents, 12500);
    for (const privateField of ['recipientEmail', 'paper', 'publicLinkPath', 'snapshotHash'])
      assert.equal(privateField in result, false);
  }
  await assert.rejects(estimateReview('publish', scopedHandoff, permissionIds.filter(key => key !== 'estimates.send')), AuthorizationAccessError);
  await assert.rejects(reviewAIEstimateAction(web, scopedHandoff, permissionIds, { estimateNumber: saved.number, revision: 1, action: 'publish' }),
    AuthorizationAccessError);
  assert.deepEqual(await effectCounts(), draftEffects);
  await shareEstimate(web, member, permissionIds, {
    workspaceId: member.workspaceId, estimateId: jobDraft.id, expectedVersion: jobDraft.version,
    mode: 'publish', submissionId: randomUUID(), snapshotHash: sharing.snapshotHash,
  });
  const source = await db('estimates').where({ id: jobDraft.id }).first();
  const snapshot = await db('estimate_snapshots').where({ estimateId: jobDraft.id }).first();
  const links = await db('estimate_share_tokens').where({ estimateId: jobDraft.id }).orderBy('id');
  assert.equal(links.length, 1);
  const publishedEffects = await effectCounts();
  for (const action of ['record_decision', 'void'])
    assert.equal((await estimateReview(action)).status, 'published');
  await assert.rejects(estimateReview('resend'), AuthorizationAccessError);
  assert.deepEqual(await effectCounts(), publishedEffects);
  const revisionArgs = { estimateNumber: jobDraft.number, revision: 1 };
  const prepare = (actor: AIReadAuthority = authority) => prepareAIEstimateRevisionDraft(web, actor, permissionIds, revisionArgs);
  const revisionActor = { ...authority, grants: { ...grants, 'estimates.revision.draft': 'assigned_job' } } as const;
  const confirm = (raw: unknown, actor: AIReadAuthority = revisionActor) => confirmAIEstimateRevisionDraft(web, actor, permissionIds, raw);
  await assert.rejects(prepare({ ...authority, grants: { ...grants, 'estimates.revision.draft': undefined } }), AuthorizationAccessError);
  const review = await prepare(revisionActor);
  assert.equal(review.action, 'create');
  assert.equal(review.version, source.version);
  assert.equal(review.draftRevision, 2);
  for (const privateField of ['values', 'snapshotHash', 'recipientEmail', 'paymentLink'])
    assert.equal(privateField in review, false);
  const expiredReview = await prepare(revisionActor);
  await db('aiEstimateRevisionReviews').where({ id: expiredReview.reviewId }).update({ expiresAt: new Date(0) });
  const competingReview = await prepare(revisionActor);
  const approval = { estimateId: review.id, expectedVersion: review.version, reviewId: review.reviewId, confirmation: 'revise' };
  assert.throws(() => confirm({ ...approval, confirmation: undefined }), /invalid/i);
  await assert.rejects(confirm({ ...approval, expectedVersion: review.version + 1 }), EstimateDraftConflictError);
  await assert.rejects(confirm({ ...approval, reviewId: expiredReview.reviewId }), EstimateDraftConflictError);
  await assert.rejects(confirm(approval, { workspace: other.workspaceId, sub: other.userId, grants }), AuthorizationAccessError);
  await assert.rejects(confirmAIEstimateRevisionDraft(web, revisionActor,
    permissionIds.filter(key => key !== 'estimates.create'), approval), AuthorizationAccessError);
  await db('jobs').where({ id: jobId }).update({ primaryOwnerId: null });
  await assert.rejects(confirm(approval), AuthorizationAccessError);
  await db('jobs').where({ id: jobId }).update({ primaryOwnerId: member.userId });
  const [revision, revisionRetry] = await Promise.all([confirm(approval), confirm(approval)]);
  assert.deepEqual(revision, revisionRetry);
  assert.equal(revision.revision, 2);
  await assert.rejects(confirm({ ...approval, reviewId: competingReview.reviewId }), EstimateDraftConflictError);
  const reopen = await prepare(revisionActor);
  assert.equal(reopen.action, 'reuse');
  assert.deepEqual(await confirm({ ...approval, reviewId: reopen.reviewId }), revision);
  assert.equal((await db('estimates').where({ sourceEstimateId: jobDraft.id, status: 'draft' })).length, 1);
  assert.equal((await db('estimate_operation_receipts').where({ operation: 'revise', submissionId: review.reviewId })).length, 1);
  const detailActor: AIReadAuthority = { ...authority, grants: {
    'leads.read': 'workspace', 'estimates.read': 'workspace', 'estimates.revision.detail': 'assigned_job',
  } };
  const editActor: AIReadAuthority = { ...authority, grants: {
    'leads.read': 'workspace', 'estimates.read': 'workspace', 'estimates.revision.update': 'assigned_job',
  } };
  const getRevision = (actor: AIReadAuthority = detailActor, revisionNumber = revision.revision) =>
    readAIEstimateRevisionDraft(web, actor, permissionIds, { estimateNumber: revision.number, revision: revisionNumber });
  const patchRevision = (raw: unknown, actor: AIReadAuthority = editActor) =>
    updateAIEstimateRevisionDraft(web, actor, permissionIds, raw);
  const revisionPatch = {
    estimateId: revision.id, expectedVersion: revision.version, submissionId: randomUUID(),
    fields: { details: { name: 'Updated revision draft' }, terms: { message: 'Updated draft message' } },
  };
  const draftBeforeEdit = await getRevision();
  const draftBeforeRow = await db('estimates').where({ id: revision.id }).first();
  const itemsBefore = await db('estimate_items').where({ estimateId: revision.id }).orderBy('id');
  assert.equal(draftBeforeEdit.id, revision.id);
  assert.equal(draftBeforeEdit.version, revision.version);
  assert.equal(draftBeforeEdit.revision, 2);
  assert.equal('paymentLink' in draftBeforeEdit, false);
  assert.throws(() => getRevision(detailActor, 1), /too small/i);
  await assert.rejects(getRevision(detailActor, 3), AuthorizationAccessError);
  await assert.rejects(getRevision(revisionActor), AuthorizationAccessError);
  await assert.rejects(getRevision(editActor), AuthorizationAccessError);
  await assert.rejects(read(authority, revision.number), AuthorizationAccessError);
  await assert.rejects(patchRevision(revisionPatch, revisionActor), AuthorizationAccessError);
  await assert.rejects(patchRevision(revisionPatch, detailActor), AuthorizationAccessError);
  await assert.rejects(patchRevision(revisionPatch, { ...editActor, workspace: other.workspaceId, sub: other.userId }), AuthorizationAccessError);
  await assert.rejects(patchRevision({ ...revisionPatch, estimateId: jobDraft.id }), AuthorizationAccessError);
  await assert.rejects(patchRevision({ ...revisionPatch, estimateId: saved.id }), AuthorizationAccessError);
  await assert.rejects(update(authority, revisionPatch), AuthorizationAccessError);
  await assert.rejects(updateAIEstimateRevisionDraft(web, editActor,
    permissionIds.filter(key => key !== 'estimates.update'), revisionPatch), AuthorizationAccessError);
  for (const fields of [{ paymentLink: 'https://example.test/pay' }, { terms: { deposit: { type: 'none' } } }])
    assert.throws(() => patchRevision({ ...revisionPatch, fields }), /unrecognized/i);
  const [changedRevision, repeatedPatch] = await Promise.all([patchRevision(revisionPatch), patchRevision(revisionPatch)]);
  assert.deepEqual(repeatedPatch, changedRevision);
  assert.equal(changedRevision.version, revision.version + 1);
  assert.deepEqual(await getRevision(), {
    ...draftBeforeEdit, version: changedRevision.version, name: revisionPatch.fields.details.name,
    terms: { ...draftBeforeEdit.terms, message: revisionPatch.fields.terms.message },
  });
  const draftAfterRow = await db('estimates').where({ id: revision.id }).first();
  for (const key of ['sourceEstimateId', 'status', 'paymentLink', 'squareDepositRevision', 'depositType', 'depositValue'])
    assert.deepEqual(draftAfterRow[key], draftBeforeRow[key]);
  assert.deepEqual(await db('estimate_items').where({ estimateId: revision.id }).orderBy('id'), itemsBefore);
  assert.equal((await db('estimate_operation_receipts').where({ operation: 'update', submissionId: revisionPatch.submissionId })).length, 1);
  assert.equal((await db('estimate_activity').where({ estimateId: revision.id, type: 'draft.saved' })).length, 1);
  await assert.rejects(patchRevision({ ...revisionPatch, fields: { scope: 'Changed request' } }), EstimateDraftConflictError);
  await assert.rejects(patchRevision({ ...revisionPatch, submissionId: randomUUID() }), EstimateDraftConflictError);
  assert.deepEqual(await db('estimates').where({ id: jobDraft.id }).first(), source);
  assert.deepEqual(await db('estimate_snapshots').where({ estimateId: jobDraft.id }).first(), snapshot);
  assert.deepEqual(await db('estimate_share_tokens').where({ estimateId: jobDraft.id }).orderBy('id'), links);
  assert.equal((await db('estimate_share_tokens').where({ estimateId: revision.id })).length, 0);
  assert.equal((await db('estimate_deliveries').whereIn('estimateId', [jobDraft.id, revision.id])).length, 0);
  const estimateSearch = await searchAIEstimates(web, authority, permissionIds, { search: revision.number });
  assert.deepEqual(estimateSearch.rows.map(row => row.id), [revision.id]);
  const history = await readAIEstimateRevisionHistory(web, authority, permissionIds, { estimateNumber: revision.number });
  assert.deepEqual(history.rows.map(row => row.id), [revision.id, jobDraft.id]);
  assert.deepEqual((await readAIEstimateRevisionHistory(web, authority, permissionIds, {
    estimateNumber: revision.number, beforeRevision: 2,
  })).rows.map(row => row.id), [jobDraft.id]);
  await db('jobs').where({ id: jobId }).update({ primaryOwnerId: null });
  await assert.rejects(read(scoped, jobDraft.number), AuthorizationAccessError);
  await assert.rejects(getRevision(), AuthorizationAccessError);
  await assert.rejects(patchRevision(revisionPatch), AuthorizationAccessError);
  const assignedHistory: AIReadAuthority = { ...authority, grants: { ...grants, 'estimates.history': 'assigned_job' } };
  await assert.rejects(readAIEstimateRevisionHistory(web, assignedHistory, permissionIds, { estimateNumber: revision.number }),
    AuthorizationAccessError);

  const organized = await create(authority, {
    ...command, submissionId: randomUUID(), fields: { ...command.fields, details: {
      name: 'Synthetic organization and conversion', recipientName: 'Synthetic recipient',
      recipientEmail: 'organization@example.test', serviceAddress: '12 Test Street',
    } },
  });
  const publish = await readEstimateSharingReview(web, member, permissionIds, organized.id);
  await shareEstimate(web, member, permissionIds, {
    workspaceId: member.workspaceId, estimateId: organized.id, expectedVersion: organized.version,
    mode: 'publish', submissionId: randomUUID(), snapshotHash: publish.snapshotHash,
  });
  const decision = await readEstimateDecisionReview(web, member, permissionIds, organized.id);
  const accepted = await recordEstimateDecision(web, member, permissionIds, {
    workspaceId: member.workspaceId, estimateId: organized.id, mode: 'record', expectedDecisionId: null, outcome: 'accepted',
    decisionDate: decision.today, channel: 'phone', note: '', submissionId: randomUUID(),
    expectedVersion: decision.estimate.version, snapshotHash: decision.snapshotHash,
  });
  const correction = await reviewAIEstimateAction(web, authority, permissionIds, {
    estimateNumber: organized.number, revision: 1, action: 'correct_decision',
  });
  assert.equal(correction.status, 'accepted');
  assert.equal(correction.version, accepted.version);
  assert.equal('decision' in correction, false);
  const conversionTables = ['invoices', 'invoiceEstimateConversions', 'invoiceConversionReceipts'];
  const conversionCounts = async () => Promise.all(conversionTables.map(async table => (
    await db(table).where({ workspaceId: member.workspaceId }).count('* as count').first()
  )?.count));
  const beforeHandoff = await conversionCounts();
  const handoff = await openAIInvoiceConversion(web, authority, permissionIds, { estimateId: organized.id });
  assert.equal(handoff.number, organized.number);
  assert.equal(handoff.totalCents, 12500);
  assert.equal('snapshotHash' in handoff, false);
  assert.deepEqual(await conversionCounts(), beforeHandoff);
  const archiveArgs = { estimateNumber: organized.number, revision: 1, action: 'archive' };
  const prepared = await prepareAIEstimateArchive(web, authority, permissionIds, archiveArgs);
  assert.equal(prepared.version, accepted.version);
  assert.match(prepared.effect, /current version/);
  const archive = {
    estimateId: organized.id, expectedVersion: prepared.version, reviewId: prepared.reviewId, action: 'archive', confirmation: 'confirm',
  };
  await assert.rejects(confirmAIEstimateArchive(web, authority, permissionIds, { ...archive, action: 'restore' }), EstimateDraftConflictError);
  await assert.rejects(confirmAIEstimateArchive(web, authority, permissionIds.filter(key => key !== 'estimates.archive'), archive),
    AuthorizationAccessError);
  const expiredArchive = await prepareAIEstimateArchive(web, authority, permissionIds, archiveArgs);
  await db('aiEstimateArchiveReviews').where({ id: expiredArchive.reviewId }).update({ expiresAt: new Date(0) });
  await assert.rejects(confirmAIEstimateArchive(web, authority, permissionIds, { ...archive, reviewId: expiredArchive.reviewId }),
    EstimateDraftConflictError);
  const protectedTables = ['estimate_snapshots', 'estimate_share_tokens', 'estimate_deliveries', 'estimate_decisions'];
  const protectedRows = () => Promise.all(protectedTables.map(table => db(table).where({ estimateId: organized.id }).orderBy('id')));
  const baseline = await protectedRows();
  const [archived, again] = await Promise.all([
    confirmAIEstimateArchive(web, authority, permissionIds, archive),
    confirmAIEstimateArchive(web, authority, permissionIds, archive),
  ]);
  assert.deepEqual(archived, again);
  assert.equal(archived.archived, true);
  assert.deepEqual((await searchAIEstimates(web, authority, permissionIds, { search: organized.number })).rows, []);
  await assert.rejects(readAIEstimateRevisionHistory(web, authority, permissionIds, { estimateNumber: organized.number }),
    AuthorizationAccessError);
  const restore = await prepareAIEstimateArchive(web, authority, permissionIds, { ...archiveArgs, action: 'restore' });
  const restored = await confirmAIEstimateArchive(web, authority, permissionIds, {
    ...archive, expectedVersion: restore.version, reviewId: restore.reviewId, action: 'restore',
  });
  assert.equal(restored.archived, false);
  assert.equal(restored.version, archived.version + 1);
  assert.equal((await db('estimates').where({ id: organized.id }).first('status')).status, 'accepted');
  assert.deepEqual(await protectedRows(), baseline);
  assert.equal((await db('estimate_activity').where({ estimateId: organized.id }).whereIn('type', ['archived', 'restored'])).length, 2);
  assert.equal((await db('estimate_operation_receipts').where({ estimateId: organized.id }).whereIn('operation', ['archive', 'restore'])).length, 2);

  await db('estimates').where({ id: saved.id }).update({ archivedAt: db.fn.now(), archivedBy: member.userId });
  await assert.rejects(read(authority, saved.number), AuthorizationAccessError);
  await assert.rejects(update(authority, { ...edit, expectedVersion: 2, submissionId: randomUUID() }), AuthorizationAccessError);
}

async function verifyCustomerOperations(
  member: { workspaceId: string; userId: string },
  other: { workspaceId: string; userId: string },
) {
  const authority: AIReadAuthority = {
    workspace: member.workspaceId,
    sub: member.userId,
    grants: {
      'leads.read': 'workspace', 'customers.read': 'workspace', 'customers.detail': 'workspace',
      'customers.create': 'enabled', 'customers.update': 'workspace', 'customers.archive': 'workspace',
      'customers.export': 'workspace',
    },
  };
  const legacy = { ...authority, grants: { 'leads.read': 'workspace', 'customers.read': 'workspace' } } as const;
  const hiddenValues = { ownerId: member.userId, internalNotes: 'Internal fixture notes' };
  const values = {
    name: 'Cedar Office', type: 'business', companyName: 'Cedar', email: 'cedar@example.test',
    phone: '555-010-1234', location: '10 Test Street',
  };
  const { customerId } = await createCustomer(web, member, permissionIds, {
    workspaceId: member.workspaceId, submissionId: randomUUID(), values: { ...values, ...hiddenValues },
    marketingConsent: customerMarketingNoticeVersion,
  });
  const { customerId: foreignId } = await createCustomer(web, other, permissionIds, {
    workspaceId: other.workspaceId, submissionId: randomUUID(), values: { ...values, ownerId: '', internalNotes: '' },
  });
  const target = { number: 'CU-0001' };
  const read = () => readAICustomer(web, authority, permissionIds, target);
  assert.deepEqual(await read(), { ...target, ...values, id: customerId, version: 1, archived: false });
  await assert.rejects(async () => readAICustomer(web, legacy, permissionIds, target), AuthorizationAccessError);
  const create = { submissionId: randomUUID(), values: { ...values, name: 'Duplicate example' } };
  await assert.rejects(changeAICustomer(web, authority, permissionIds, 'create_customer', create), CustomerDuplicateError);
  const confirmed = { ...create, allowDuplicate: true };
  const result = await changeAICustomer(web, authority, permissionIds, 'create_customer', confirmed);
  assert.deepEqual(await changeAICustomer(web, authority, permissionIds, 'create_customer', confirmed), result);
  const edit = { customerId, submissionId: randomUUID(), expectedVersion: 1, changes: { email: '', name: 'Cedar Shop' } };
  await assert.rejects(async () => changeAICustomer(web, legacy, permissionIds, 'update_customer', edit), AuthorizationAccessError);
  await assert.rejects(changeAICustomer(web, authority, permissionIds, 'update_customer', {
    ...edit, customerId: foreignId,
  }), AuthorizationAccessError);
  await assert.rejects(changeAICustomer(web, authority, permissionIds, 'update_customer', {
    ...edit, changes: { internalNotes: 'Forbidden' },
  }), /unrecognized/i);
  const ownerUpdate = { workspaceId: member.workspaceId, role: 'owner', permission: 'customers.update' };
  const policy = await db('workspaceRolePolicies').where(ownerUpdate).first();
  assert.ok(policy);
  await db('workspaceRolePolicies').where(ownerUpdate).delete();
  await assert.rejects(changeAICustomer(web, authority, permissionIds, 'update_customer', edit), AuthorizationAccessError);
  await db('workspaceRolePolicies').insert(policy);
  const edits = await Promise.all([
    changeAICustomer(web, authority, permissionIds, 'update_customer', edit),
    changeAICustomer(web, authority, permissionIds, 'update_customer', edit),
  ]);
  assert.deepEqual(edits, [{ customerId, version: 2 }, { customerId, version: 2 }]);
  const row = await db('customers').where({ id: customerId }).first();
  for (const key of ['companyName', 'type', 'phone', 'location'] as const) assert.equal(row[key], values[key]);
  assert.equal(row.ownerId, hiddenValues.ownerId);
  assert.equal(row.internalNotes, hiddenValues.internalNotes);
  assert.equal(row.email, '');
  assert.equal(row.name, 'Cedar Shop');
  assert.ok((await db('customerEmailMarketingConsents').where({ customerId }).first()).revokedAt);
  for (const replay of [{ ...edit, submissionId: randomUUID() }, { ...edit, changes: { name: 'Changed payload' } }])
    await assert.rejects(changeAICustomer(web, authority, permissionIds, 'update_customer', replay), CustomerConflictError);
  const archive = { customerId, expectedVersion: 2, submissionId: randomUUID() };
  assert.deepEqual(await changeAICustomer(web, authority, permissionIds, 'archive_customer', archive), { customerId, version: 3 });
  assert.deepEqual(await changeAICustomer(web, authority, permissionIds, 'archive_customer', archive), { customerId, version: 3 });
  assert.equal((await read()).archived, true);
  const directoryOnly = { ...authority, grants: { ...authority.grants, 'customers.archive': undefined } };
  await assert.rejects(readAICustomer(web, directoryOnly, permissionIds, target), AuthorizationAccessError);
  const restore = { customerId, expectedVersion: 3, submissionId: randomUUID() };
  assert.deepEqual(await changeAICustomer(web, authority, permissionIds, 'restore_customer', restore), { customerId, version: 4 });
  assert.deepEqual(await changeAICustomer(web, authority, permissionIds, 'restore_customer', restore), { customerId, version: 4 });
  assert.equal((await read()).archived, false);
  await checkAICustomerExport(web, authority, permissionIds);
  await assert.rejects(checkAICustomerExport(web, authority, permissionIds.filter((id) => id !== 'customers.export')), AuthorizationAccessError);
}

async function verifyBatch4Projections(member: { workspaceId: string; userId: string }) {
  const { workspaceId, userId } = member;
  const authority: AIReadAuthority = { workspace: workspaceId, sub: userId, grants: {
    'leads.read': 'workspace', 'jobs.read': 'workspace', 'estimates.read': 'workspace', 'invoices.read': 'workspace',
    'calendar.read': 'workspace', 'materials.read': 'enabled', 'materials.detail': 'enabled', 'materials.manage': 'enabled',
    'materials.price.detail': 'enabled', 'materials.export.handoff': 'enabled',
    'settings.business.read': 'enabled', 'settings.defaults.detail': 'enabled',
    'integrations.read': 'enabled', 'integrations.providers.detail': 'enabled',
    'workflows.read': 'enabled', 'workflows.configuration': 'enabled', 'workflows.resume.handoff': 'enabled',
    'reports.operations.scope': 'workspace', 'reports.scope.leads.read': 'workspace', 'reports.scope.jobs.read': 'workspace',
    'reports.scope.calendar.read': 'workspace', 'reports.scope.invoices.read': 'workspace', 'reports.scope.estimates.read': 'workspace',
    'reports.jobs.summary': 'enabled', 'reports.calendar.summary': 'enabled',
    'reports.estimates.summary': 'enabled', 'reports.invoices.summary': 'enabled', 'reports.activity.summary': 'enabled',
    'reports.summary.export': 'enabled', 'home.access': 'workspace', 'home.jobs.summary': 'workspace', 'home.activity.detail': 'workspace',
    'home.activity.leads': 'workspace', 'home.activity.jobs': 'workspace',
  } };
  const workflowId = randomUUID();
  await db('workflows').insert({ workspaceId, id: workflowId, name: 'Batch 4 Workflow', rule: 'Internal test', status: 'paused',
    definition: { kind: 'unscheduled_estimate', businessDays: 2, recipientId: userId, recipientName: 'Private fixture recipient', timezone: 'UTC' } });
  await db('workflowSteps').insert([{ id: randomUUID(), workflowId, workspaceId, status: 'queued', dueAt: new Date() },
    { id: randomUUID(), workflowId, workspaceId, status: 'held', dueAt: new Date() }]);
  const configuration = await readAIWorkflowConfiguration(web, authority, permissionIds, { workflowId });
  assert.deepEqual([configuration.queued, configuration.held], [1, 1]);
  assert.ok(configuration.rule && !configuration.rule.includes('Private fixture recipient'));
  const legacy = await db('workflows').where({ workspaceId, name: 'Connector pause fixture_%' }).first('id');
  const legacyConfiguration = await readAIWorkflowConfiguration(web, authority, permissionIds, { workflowId: legacy.id });
  assert.equal(legacyConfiguration.rule, null);
  const held = await db('workflowSteps').where({ workspaceId, workflowId: legacy.id, status: 'held' }).count('* as count').first();
  assert.equal(legacyConfiguration.held, Number(held?.count));
  assert.ok(legacyConfiguration.held > 0);
  assert.equal((await openAIWorkflowReview(web, authority, permissionIds, { workflowId, action: 'resume' })).id, workflowId);
  await assert.rejects(openAIWorkflowReview(web, authority, permissionIds.filter(permission => permission !== 'workflows.manage'),
    { workflowId, action: 'resume' }), AuthorizationAccessError);
  assert.equal((await db('workflows').where({ id: workflowId }).first('status')).status, 'paused');
  assert.equal((await db('workflowManualRuns').where({ workflowId })).length, 0);

  const period = { from: '2026-03-01', to: '2026-03-10' };
  for (const [area, input] of [
    ['jobs', { period }], ['calendar', { period, selected: 'visits' }], ['estimates', { period, selected: 'decided' }],
    ['invoices', { period, view: 'invoiced', selected: 'issued' }], ['activity', { period }],
  ] as const) {
    const result = await readAIReportSummary(web, authority, permissionIds, input, area);
    assert.equal(result.query.workspaceId, workspaceId);
    assert.deepEqual(result.query.period, period);
    assert.ok(Object.values(result.counts).every(Number.isSafeInteger));
    assert.equal(result.canExport, false);
    assert.ok(!/Cents|evidence|rows/.test(JSON.stringify(result.counts)));
  }
  await assert.rejects(readAIReportSummary(web, { ...authority, grants: {
    ...authority.grants, 'reports.scope.jobs.read': undefined,
  } }, permissionIds, { period }, 'jobs'), AuthorizationAccessError);
  await assert.rejects(readAIReportSummary(web, authority, permissionIds.filter(permission => permission !== 'jobs.read'),
    { period }, 'jobs'), AuthorizationAccessError);
  const exportPolicy = { workspaceId, role: 'owner', permission: 'reports.export' };
  await db('workspaceRolePolicies').insert({ ...exportPolicy, scope: 'enabled' });
  try {
    const input = { period, view: 'invoiced', selected: 'issued' };
    assert.equal((await readAIReportSummary(web, authority, permissionIds, input, 'invoices')).canExport, true);
    assert.equal((await readAIReportSummary(web, { ...authority, grants: { ...authority.grants, 'reports.summary.export': undefined } },
      permissionIds, input, 'invoices')).canExport, false);
    await assert.rejects(readAIReportSummary(web, { ...authority, grants: { ...authority.grants, 'reports.operations.scope': 'assigned' } },
      permissionIds, input, 'invoices'), AuthorizationAccessError);
  } finally {
    await db('workspaceRolePolicies').where(exportPolicy).delete();
  }
  const home = await readAIHomeJobSummary(web, authority, permissionIds);
  assert.ok(home.active >= home.attention);
  const activity = await readAIHomeActivity(web, authority, permissionIds);
  assert.ok(activity.length <= 5 && activity.every(row => !('actor' in row) && !('eventId' in row)));
  const item = await db('materialCatalog').where({ workspaceId, status: 'active' }).whereNull('archivedAt').first('id');
  const price = await readAIMaterialPrice(web, authority, permissionIds, { materialId: item.id });
  assert.ok(Number.isSafeInteger(price.priceCents) && !('costCents' in price));
  await assert.rejects(readAIMaterialPrice(web, authority, permissionIds.filter(permission => permission !== 'workorders.view_prices'),
    { materialId: item.id }), AuthorizationAccessError);
  await checkAIMaterialExport(web, authority, permissionIds);
  for (const area of ['estimates', 'leads', 'work-orders'])
    assert.equal((await readAIOperationalDefaults(web, authority, permissionIds, { area })).area, area);
  for (const provider of ['square', 'mailchimp', 'constant-contact']) {
    const result = await readAISavedProviderStatus(web, authority, permissionIds, { provider });
    assert.deepEqual(Object.keys(result), ['provider', 'status']);
  }
  console.log('PASS Batch 4 Workflow, Reports, Home, Materials, saved providers and operational defaults.');
}
