import { beforeAll, expect, it, vi } from 'vitest';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { leadReportQuerySchema, parseAILeadChange, parseAILeadRead, permissionIds } from '@salesmora/contracts';
import { AuthorizationAccessError, type Knex } from '@salesmora/data';
import { accessVerifier } from './verify-access';
import { createMcpHandler } from './mcp';

vi.mock('server-only', () => ({}));
vi.mock('../reports/invoice-workspace', () => ({ requireDefaultInvoiceWorkspace: vi.fn() }));
const reportSummary = vi.hoisted(() => vi.fn());
const workflowConfiguration = vi.hoisted(() => vi.fn());
const read = vi.hoisted(() => vi.fn());
const readIntake = vi.hoisted(() => vi.fn());
const prepareIntakeDismissal = vi.hoisted(() => vi.fn());
const dismissIntake = vi.hoisted(() => vi.fn());
const searchCustomers = vi.hoisted(() => vi.fn());
const readCustomer = vi.hoisted(() => vi.fn());
const changeCustomer = vi.hoisted(() => vi.fn());
const canExportCustomers = vi.hoisted(() => vi.fn());
const findEstimate = vi.hoisted(() => vi.fn());
const readEstimateDraft = vi.hoisted(() => vi.fn());
const prepareEstimateRevision = vi.hoisted(() => vi.fn());
const confirmEstimateRevision = vi.hoisted(() => vi.fn());
const readEstimateRevision = vi.hoisted(() => vi.fn());
const updateEstimateRevision = vi.hoisted(() => vi.fn());
const searchEstimates = vi.hoisted(() => vi.fn());
const confirmEstimateArchive = vi.hoisted(() => vi.fn());
const openInvoiceConversion = vi.hoisted(() => vi.fn());
const reviewEstimateAction = vi.hoisted(() => vi.fn());
const reviewInvoiceAction = vi.hoisted(() => vi.fn());
const listEstimateChangeOrders = vi.hoisted(() => vi.fn());
const prepareFieldOperation = vi.hoisted(() => vi.fn());
const confirmFieldOperation = vi.hoisted(() => vi.fn());
const findInvoice = vi.hoisted(() => vi.fn());
const searchInvoiceDrafts = vi.hoisted(() => vi.fn());
const searchIssuedInvoices = vi.hoisted(() => vi.fn());
const readIssuedInvoice = vi.hoisted(() => vi.fn());
const readWorkOrderDraft = vi.hoisted(() => vi.fn());
const findJob = vi.hoisted(() => vi.fn());
const readTodayJobVisits = vi.hoisted(() => vi.fn());
const readJobVisitRange = vi.hoisted(() => vi.fn());
const pauseWorkflow = vi.hoisted(() => vi.fn());
const findWorkOrder = vi.hoisted(() => vi.fn());
const findMaterial = vi.hoisted(() => vi.fn());
const readPausedWorkflows = vi.hoisted(() => vi.fn());
const readLeadIntakeTotal = vi.hoisted(() => vi.fn());
const readFilteredLeadIntake = vi.hoisted(() => vi.fn());
const checkLeadReportExport = vi.hoisted(() => vi.fn());
const readHomeIntakeCounts = vi.hoisted(() => vi.fn());
const readWebsiteSources = vi.hoisted(() => vi.fn());
const readSlackStatus = vi.hoisted(() => vi.fn());
const readIntegrationSetupStatus = vi.hoisted(() => vi.fn());
const readHomeJobAttention = vi.hoisted(() => vi.fn());
const readActiveServices = vi.hoisted(() => vi.fn());
vi.mock('@salesmora/data', () => ({
  workspaceBillingEnabled: () => false,
  readAIReportSummary: reportSummary,
  readAIWorkflowConfiguration: workflowConfiguration,
  readAILeads: read,
  readAIIntake: readIntake,
  prepareAIIntakeDismissal: prepareIntakeDismissal,
  dismissAIIntake: dismissIntake,
  lookupAICustomers: searchCustomers,
  readAICustomer: readCustomer,
  changeAICustomer: changeCustomer,
  checkAICustomerExport: canExportCustomers,
  aiCustomerWritePermissions: {
    create_customer: 'customers.create',
    update_customer: 'customers.update',
    archive_customer: 'customers.archive',
    restore_customer: 'customers.archive',
  },
  CustomerConflictError: class extends Error {},
  CustomerDuplicateError: class extends Error {},
  CustomerValidationError: class extends Error {},
  lookupAIEstimate: findEstimate,
  readAIEstimateDraft: readEstimateDraft,
  createAIEstimateDraft: vi.fn(),
  updateAIEstimateDraft: vi.fn(),
  prepareAIEstimateRevisionDraft: prepareEstimateRevision,
  confirmAIEstimateRevisionDraft: confirmEstimateRevision,
  readAIEstimateRevisionDraft: readEstimateRevision,
  updateAIEstimateRevisionDraft: updateEstimateRevision,
  searchAIEstimates: searchEstimates,
  readAIEstimateRevisionHistory: vi.fn(),
  prepareAIEstimateArchive: vi.fn(),
  confirmAIEstimateArchive: confirmEstimateArchive,
  EstimateDraftConflictError: class extends Error {},
  EstimateChangeOrderConflictError: class extends Error {},
  EstimateChangeOrderValidationError: class extends Error {},
  listAIEstimateChangeOrders: listEstimateChangeOrders,
  EstimateDraftValidationError: class extends Error {},
  lookupAIInvoice: findInvoice,
  searchAIInvoiceDrafts: searchInvoiceDrafts,
  searchAIIssuedInvoices: searchIssuedInvoices,
  readAIIssuedInvoice: readIssuedInvoice,
  openAIInvoiceConversion: openInvoiceConversion,
  reviewAIEstimateAction: reviewEstimateAction,
  reviewAIInvoiceAction: reviewInvoiceAction,
  readAIInvoiceDraft: vi.fn(),
  createAIInvoiceDraft: vi.fn(),
  updateAIInvoiceDraft: vi.fn(),
  InvoiceDraftConflictError: class extends Error {},
  InvoiceDraftContextError: class extends Error {},
  InvoiceDraftCancelledError: class extends Error {},
  InvoiceDraftValidationError: class extends Error {},
  lookupAIJob: findJob,
  searchAIJobs: vi.fn(),
  readAIJob: vi.fn(),
  updateAIJob: vi.fn(),
  JobConflictError: class extends Error {},
  JobValidationError: class extends Error {},
  readAITodayJobVisits: readTodayJobVisits,
  readAIJobVisitRange: readJobVisitRange,
  lookupAIWorkOrder: findWorkOrder,
  readAIWorkOrderDraft: readWorkOrderDraft,
  searchAIWorkOrders: vi.fn(),
  readAIOperationalWorkOrder: vi.fn(),
  createAIWorkOrderDraft: vi.fn(),
  updateAIWorkOrderDraft: vi.fn(),
  WorkOrderConflictError: class extends Error {},
  WorkOrderValidationError: class extends Error {},
  lookupAIMaterial: findMaterial,
  searchAIMaterials: vi.fn(),
  readAIMaterial: vi.fn(),
  changeAIMaterial: vi.fn(),
  MaterialConflictError: class extends Error {},
  MaterialValidationError: class extends Error {},
  readAIPausedWorkflows: readPausedWorkflows,
  searchAIWorkflows: vi.fn(),
  readAIWorkflow: vi.fn(),
  pauseAIWorkflow: pauseWorkflow,
  prepareAIFieldOperation: prepareFieldOperation,
  confirmAIFieldOperation: confirmFieldOperation,
  readAIFieldVisit: vi.fn(),
  listAIUnscheduledVisits: vi.fn(),
  searchAIFieldStaff: vi.fn(),
  readAIFieldTasks: vi.fn(),
  WorkflowConflictError: class extends Error {},
  readAILeadIntakeTotal: readLeadIntakeTotal,
  readAIFilteredLeadIntake: readFilteredLeadIntake,
  checkAILeadReportExport: checkLeadReportExport,
  readAIHomeIntakeCounts: readHomeIntakeCounts,
  readAIWebsiteCaptureSources: readWebsiteSources,
  readAISlackIntegrationStatus: readSlackStatus,
  readAIIntegrationSetupStatus: readIntegrationSetupStatus,
  readAIHomeJobAttentionCount: readHomeJobAttention,
  readAIActiveServices: readActiveServices,
  searchAIServices: vi.fn(),
  changeAIService: vi.fn(),
  ServiceSettingsConflict: class extends Error {},
  ServiceSettingsInvalid: class extends Error {},
  searchAIWebsiteDrafts: vi.fn(),
  readAIWebsiteDraft: vi.fn(),
  createAIWebsiteDraft: vi.fn(),
  updateAIWebsiteDraft: vi.fn(),
  CaptureDraftConflictError: class extends Error {},
  CaptureDraftValidationError: class extends Error {},
  AuthorizationAccessError: class extends Error {},
}));
const origin = 'https://fixture.example.test',
  resource = origin + '/api/mcp';
const now = Math.floor(Date.now() / 1000);
const claims = {
  iss: origin,
  aud: resource,
  sub: 'member',
  client_id: 'client',
  azp: 'client',
  jti: 'fixture',
  scope: 'offline_access',
  application: 'claude',
  workspace: '40000000-0000-4000-8000-000000000001',
  connection: '40000000-0000-4000-8000-000000000002',
  grants: { 'leads.read': 'assigned' },
  iat: now,
  exp: now + 900,
};
let key: CryptoKey;
let keys: Awaited<ReturnType<typeof exportJWK>>[];
beforeAll(async () => {
  const pair = await generateKeyPair('EdDSA', { crv: 'Ed25519' });
  key = pair.privateKey;
  keys = [{ ...(await exportJWK(pair.publicKey)), kid: 'fixture', alg: 'EdDSA' }];
});
const issue = (extra: object = {}, typ = 'at+jwt') =>
  new SignJWT({ ...claims, ...extra }).setProtectedHeader({ kid: 'fixture', alg: 'EdDSA', typ }).sign(key);
const verify = accessVerifier(resource, async () => ({ keys }));

it('requires separate Invoice and Work Order draft grants and returns scoped links', async () => {
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const grants = { ...claims.grants, 'invoices.read': 'workspace', 'workorders.read': 'workspace' };
  const previous = await issue({ grants });
  const current = await issue({ grants: {
    ...grants, 'invoices.draft.detail': 'workspace', 'invoices.create': 'workspace',
    'workorders.draft.detail': 'workspace', 'workorders.create': 'enabled',
  } });
  async function invoke(bearer: string, name?: string, args: object = {}) {
    const response = await handle(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name ? 'tools/call' : 'tools/list',
        params: name ? { name, arguments: args } : {} }),
    }));
    return (await response.json()).result;
  }
  const previousNames = (await invoke(previous)).tools.map((tool: { name: string }) => tool.name);
  const currentNames = (await invoke(current)).tools.map((tool: { name: string }) => tool.name);
  for (const name of ['get_invoice_status', 'get_work_order_status'])
    expect(previousNames).toContain(name);
  for (const name of ['search_invoice_drafts', 'get_invoice_draft', 'create_invoice_draft', 'get_work_order_draft', 'create_work_order_draft']) {
    expect(previousNames).not.toContain(name);
    expect(currentNames).toContain(name);
  }
  for (const name of ['update_invoice_draft', 'update_work_order_draft', 'issue_invoice', 'issue_work_order'])
    expect(currentNames).not.toContain(name);
  expect((await invoke(previous, 'search_invoice_drafts', { search: 'fixture' })).isError).toBe(true);
  expect((await invoke(previous, 'get_work_order_draft', { workOrderNumber: 'WO-0001' })).isError).toBe(true);
  searchInvoiceDrafts.mockResolvedValueOnce({ rows: [{ id: claims.connection, name: 'Fixture' }], page: 1, hasMore: false });
  readWorkOrderDraft.mockResolvedValueOnce({ id: claims.connection, number: 'WO-0001', version: 2 });
  const invoice = await invoke(current, 'search_invoice_drafts', { search: 'fixture' });
  expect(JSON.parse(invoice.content[0].text).rows[0].invoiceUrl)
    .toBe(`${origin}/invoices/${claims.connection}?workspace=${claims.workspace}`);
  const workOrder = await invoke(current, 'get_work_order_draft', { workOrderNumber: 'WO-0001' });
  expect(JSON.parse(workOrder.content[0].text).workOrderUrl)
    .toBe(`${origin}/work-orders/${claims.connection}?workspace=${claims.workspace}`);
});

it('offers Job and Materials actions only after the corresponding module consent', async () => {
  const handler = createMcpHandler({} as Knex, { resource, jwks: async () => Response.json({ keys }) }, permissionIds);
  const grants = { ...claims.grants, 'jobs.read': 'assigned', 'materials.read': 'enabled' };
  async function names(scope: object) {
    const bearer = await issue({ grants: scope });
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    }));
    return (await response.json()).result.tools.map((tool: { name: string }) => tool.name);
  }
  const old = await names(grants);
  expect(old).toEqual(expect.arrayContaining(['get_job_status', 'get_material_by_sku']));
  expect(old).not.toContain('search_jobs');
  expect(old).not.toContain('get_material');
  const readOnly = await names({ ...grants, 'jobs.detail': 'assigned', 'materials.detail': 'enabled' });
  expect(readOnly).toEqual(expect.arrayContaining(['search_jobs', 'get_job', 'search_materials', 'get_material']));
  expect(readOnly).not.toContain('update_job');
  expect(readOnly).not.toContain('create_material');
  const editable = await names({ ...grants, 'jobs.update': 'assigned', 'materials.manage': 'enabled' });
  expect(editable).toEqual(expect.arrayContaining(['update_job', 'create_material', 'update_material', 'archive_material', 'restore_material']));
  expect(editable).not.toContain('create_job');
  expect(editable).not.toContain('approve_material');
});

it('exposes only consented Services and website draft tools with the required enabled permissions', async () => {
  const baseline = { ...claims.grants, 'settings.business.read': 'enabled', 'leadCapture.read': 'workspace' };
  const read = { ...baseline, 'settings.services.detail': 'enabled', 'leadCapture.draft.detail': 'workspace' };
  const editable = {
    ...read, 'settings.services.manage': 'enabled', 'leadCapture.create': 'enabled', 'leadCapture.update': 'workspace',
  };
  async function names(grants: object, enabled: readonly (typeof permissionIds)[number][] = permissionIds) {
    const bearer = await issue({ grants });
    const handler = createMcpHandler({} as Knex, { resource, jwks: async () => Response.json({ keys }) }, enabled);
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    }));
    return (await response.json()).result.tools.map((tool: { name: string }) => tool.name);
  }
  const prior = await names(baseline);
  expect(prior).toEqual(expect.arrayContaining(['list_active_services', 'list_website_capture_sources']));
  expect(prior).not.toContain('search_services');
  expect(prior).not.toContain('search_website_drafts');
  const readOnly = await names(read);
  expect(readOnly).toEqual(expect.arrayContaining(['search_services', 'search_website_drafts', 'get_website_draft']));
  expect(readOnly).not.toContain('create_service');
  expect(readOnly).not.toContain('update_website_draft');
  const full = await names(editable);
  expect(full).toEqual(expect.arrayContaining([
    'create_service', 'rename_service', 'archive_service', 'restore_service', 'create_website_draft', 'update_website_draft',
  ]));
  expect(full.filter((name: string) => /service|website/.test(name)).sort()).toEqual([
    'archive_service', 'create_service', 'create_website_draft', 'get_website_draft', 'list_active_services',
    'list_website_capture_sources', 'rename_service', 'restore_service', 'search_services', 'search_website_drafts', 'update_website_draft',
  ]);
  const reduced = await names(editable, permissionIds.filter(id => id !== 'settings.business.update' && id !== 'leadCapture.update'));
  expect(reduced).not.toContain('archive_service');
  expect(reduced).not.toContain('update_website_draft');
  expect(reduced).toContain('create_website_draft');
});

it('requires a separately consented dismissal and returns the exact review and signed-in item link', async () => {
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handler = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, permissionIds.filter(id => id !== 'intake.dismiss'));
  const base = { ...claims.grants, 'intake.read': 'workspace' };
  const reviewed = { ...base, 'intake.dismiss': 'workspace' };
  async function invoke(handle: typeof handler, grants: object, name?: string, args: object = {}) {
    const bearer = await issue({ grants });
    const response = await handle(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: 'Bearer ' + bearer },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name ? 'tools/call' : 'tools/list', params: name ? { name, arguments: args } : {} }),
    }));
    return (await response.json()).result;
  }
  const names = (result: { tools: { name: string }[] }) => result.tools.map(tool => tool.name);
  expect(names(await invoke(handler, base))).not.toContain('dismiss_intake');
  expect(names(await invoke(disabled, reviewed))).not.toContain('prepare_intake_dismissal');
  const live = names(await invoke(handler, reviewed));
  expect(live).toEqual(expect.arrayContaining(['list_pending_intake', 'get_pending_intake', 'prepare_intake_dismissal', 'dismiss_intake']));
  expect(live).not.toContain('approve_intake');
  const intakeId = claims.connection;
  const review = { item: { id: intakeId, version: 7 }, reviewId: claims.workspace, expiresAt: '2026-12-20T20:00:00.000Z' };
  prepareIntakeDismissal.mockResolvedValueOnce(review);
  const preview = await invoke(handler, reviewed, 'prepare_intake_dismissal', { intakeId, submissionId: claims.workspace });
  expect(JSON.parse(preview.content[0].text)).toMatchObject({
    ...review, effect: expect.stringContaining('permanently'), reviewUrl: `${origin}/intake/${intakeId}?workspace=${claims.workspace}`,
  });
  dismissIntake.mockResolvedValueOnce({ id: intakeId, status: 'dismissed', version: 8 });
  const result = await invoke(handler, reviewed, 'dismiss_intake', {
    intakeId, expectedVersion: 7, reviewId: review.reviewId, submissionId: claims.connection, confirmation: 'dismiss',
  });
  expect(JSON.parse(result.content[0].text)).toEqual({
    id: intakeId, status: 'dismissed', version: 8, reviewUrl: `${origin}/intake/${intakeId}?workspace=${claims.workspace}`,
  });
});

it('lists and calls only the Intake Review tools allowed by the signed grant and enabled permissions', async () => {
  const token = await issue({ grants: { ...claims.grants, 'intake.read': 'workspace' } });
  const leadOnly = await issue();
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, ['leads.read']);
  const call = async (handler: typeof handle, bearer: string, name?: string, args: object = {}) => {
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: name ? 'tools/call' : 'tools/list',
        params: name ? { name, arguments: args } : {},
      }),
    }));
    return (await response.json()).result;
  };
  const intakeNames = (tools: { name: string }[]) => tools.map(({ name }) => name).filter(name => name.endsWith('_intake'));
  expect(intakeNames((await call(handle, token)).tools)).toEqual(['list_pending_intake', 'get_pending_intake']);
  expect(intakeNames((await call(handle, leadOnly)).tools)).toEqual([]);
  expect(intakeNames((await call(disabled, token)).tools)).toEqual([]);
  expect((await call(handle, leadOnly, 'list_pending_intake')).isError).toBe(true);
  expect((await call(disabled, token, 'list_pending_intake')).isError).toBe(true);
  expect((await call(handle, token, 'approve_intake')).isError).toBe(true);
  for (const args of [{ workspaceId: claims.workspace }, { status: 'all' }, { pageSize: 101 }]) {
    expect((await call(handle, token, 'list_pending_intake', args)).isError).toBe(true);
  }
  expect((await call(handle, token, 'get_pending_intake', { intakeId: 'invalid' })).isError).toBe(true);
  expect(readIntake).not.toHaveBeenCalled();

  const item = { id: '40000000-0000-4000-8000-000000000003', flags: ['missing'] };
  readIntake.mockResolvedValueOnce({ item });
  const result = await call(handle, token, 'get_pending_intake', { intakeId: item.id });
  expect(JSON.parse(result.content[0].text)).toEqual({
    item,
    reviewUrl: `${origin}/intake/${item.id}?workspace=${claims.workspace}`,
  });
  expect(readIntake).toHaveBeenCalledWith(
    {}, expect.objectContaining({ workspace: claims.workspace, sub: 'member' }), permissionIds,
    { name: 'get_pending_intake', args: { intakeId: item.id } },
  );
});

it('accepts only a verified access token before its exact expiry', async () => {
  const token = await issue();
  expect((await verify(token, new Date((now + 899) * 1000))).sub).toBe('member');
  await expect(verify(token, new Date((now + 900) * 1000))).rejects.toThrow();
  await expect(verify(await issue({}, 'JWT'))).rejects.toThrow();
  const parts = token.split('.');
  parts[2] = (parts[2][0] === 'a' ? 'b' : 'a') + parts[2].slice(1);
  await expect(verify(parts.join('.'))).rejects.toThrow();
});

it('gates Customer lookup, rejects workspace overrides and returns signed-in links', async () => {
  const token = await issue({ grants: { ...claims.grants, 'customers.read': 'workspace' } });
  const leadOnly = await issue();
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, ['leads.read']);
  const invoke = async (handler: typeof handle, bearer: string, args?: object) => {
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: args ? 'tools/call' : 'tools/list',
        params: args ? { name: 'search_customers', arguments: args } : {},
      }),
    }));
    return (await response.json()).result;
  };
  expect((await invoke(handle, token)).tools).toContainEqual(expect.objectContaining({
    name: 'search_customers', annotations: { readOnlyHint: true, openWorldHint: false },
  }));
  expect((await invoke(handle, leadOnly)).tools).not.toContainEqual(expect.objectContaining({ name: 'search_customers' }));
  expect((await invoke(handle, leadOnly, { q: 'Cedar' })).isError).toBe(true);
  expect((await invoke(disabled, token, { q: 'Cedar' })).isError).toBe(true);
  for (const input of [{}, { q: ' a ' }, { q: 'Cedar', workspaceId: claims.workspace }, { q: 'Cedar', archived: true }]) {
    expect((await invoke(handle, token, input)).isError).toBe(true);
  }
  expect(searchCustomers).not.toHaveBeenCalled();

  const id = '40000000-0000-4000-8000-000000000004';
  const customer = { number: 'CU-0004', name: 'Synthetic Cedar', type: 'business', companyName: 'Cedar' };
  searchCustomers.mockResolvedValueOnce({ rows: [{ id, ...customer }], page: 1, pageSize: 25, hasMore: false });
  const result = await invoke(handle, token, { q: ' CU-0004 ' });
  expect(JSON.parse(result.content[0].text)).toEqual({
    rows: [{ ...customer, customerUrl: `${origin}/customers/${id}?workspace=${claims.workspace}` }],
    page: 1, pageSize: 25, hasMore: false,
  });
  expect(searchCustomers).toHaveBeenCalledWith({}, expect.objectContaining({ workspace: claims.workspace }), permissionIds,
    { q: 'CU-0004', page: 1, pageSize: 25 });
});

it('gates new Customers tools independently and forwards the signed authority on calls', async () => {
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const grants = { ...claims.grants, 'customers.read': 'workspace' };
  const legacy = await issue({ grants });
  const token = await issue({ grants: {
    ...grants, 'customers.detail': 'workspace', 'customers.update': 'workspace', 'customers.export': 'workspace',
  } });
  async function invoke(bearer: string, name?: string, args: object = {}) {
    const response = await handle(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name ? 'tools/call' : 'tools/list',
        params: name ? { name, arguments: args } : {} }),
    }));
    return (await response.json()).result;
  }
  const names = (await invoke(token)).tools.map((tool: { name: string }) => tool.name);
  expect(names).toEqual(expect.arrayContaining(['search_customers', 'get_customer', 'update_customer', 'export_customers']));
  for (const name of ['create_customer', 'archive_customer', 'restore_customer', 'delete_customer'])
    expect(names).not.toContain(name);
  for (const name of ['get_customer', 'update_customer', 'export_customers'])
    expect((await invoke(legacy, name)).isError).toBe(true);
  const id = '40000000-0000-4000-8000-000000000004';
  readCustomer.mockResolvedValueOnce({ id, number: 'CU-0004', name: 'Cedar', version: 3 });
  expect(JSON.parse((await invoke(token, 'get_customer', { number: 'CU-0004' })).content[0].text))
    .toMatchObject({ version: 3, customerUrl: `${origin}/customers/${id}?workspace=${claims.workspace}` });
  changeCustomer.mockRejectedValueOnce(new AuthorizationAccessError());
  const edit = { customerId: id, expectedVersion: 3, submissionId: id, changes: { phone: '' } };
  expect((await invoke(token, 'update_customer', edit)).isError).toBe(true);
  expect(changeCustomer).toHaveBeenCalledWith({}, expect.objectContaining({ workspace: claims.workspace }),
    permissionIds, 'update_customer', edit);
  expect((await invoke(token, 'export_customers', { workspace: id })).isError).toBe(true);
  canExportCustomers.mockResolvedValueOnce(undefined);
  expect(JSON.parse((await invoke(token, 'export_customers')).content[0].text))
    .toEqual({ exportUrl: `${origin}/customers?workspace=${claims.workspace}` });
});

it('keeps estimate status available independently from new draft tools and returns a workspace-bound link', async () => {
  const token = await issue({ grants: { ...claims.grants, 'estimates.read': 'assigned_job' } });
  const leadOnly = await issue();
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, ['leads.read']);
  const invoke = async (handler: typeof handle, bearer: string, args?: object, name = 'get_estimate_status') => {
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: args ? 'tools/call' : 'tools/list',
        params: args ? { name, arguments: args } : {},
      }),
    }));
    return (await response.json()).result;
  };
  const tool = expect.objectContaining({ name: 'get_estimate_status', annotations: { readOnlyHint: true, openWorldHint: false } });
  expect((await invoke(handle, token)).tools).toContainEqual(tool);
  const legacy = (await invoke(handle, token)).tools.map((entry: { name: string }) => entry.name);
  expect(legacy).not.toContain('get_estimate_draft');
  expect(legacy).not.toContain('create_estimate_draft');
  expect((await invoke(handle, token, { estimateNumber: 'EST-0042' }, 'get_estimate_draft')).isError).toBe(true);
  const draftToken = await issue({ grants: {
    ...claims.grants, 'estimates.read': 'assigned_job', 'estimates.draft.detail': 'assigned_job', 'estimates.create': 'assigned_job',
  } });
  const enabledDrafts = (await invoke(handle, draftToken)).tools.map((entry: { name: string }) => entry.name);
  expect(enabledDrafts).toEqual(expect.arrayContaining(['get_estimate_status', 'get_estimate_draft', 'create_estimate_draft']));
  expect(enabledDrafts).not.toContain('update_estimate_draft');
  expect(enabledDrafts).not.toContain('prepare_estimate_revision_draft');
  readEstimateDraft.mockResolvedValueOnce({ id: claims.connection, version: 1, number: 'EST-0042' });
  const draft = await invoke(handle, draftToken, { estimateNumber: 'EST-0042' }, 'get_estimate_draft');
  expect(JSON.parse(draft.content[0].text)).toMatchObject({
    version: 1, estimateUrl: `${origin}/estimates/${claims.connection}?workspace=${claims.workspace}`,
  });
  expect((await invoke(handle, leadOnly)).tools).not.toContainEqual(tool);
  expect((await invoke(handle, leadOnly, { estimateNumber: 'EST-0042' })).isError).toBe(true);
  expect((await invoke(disabled, token, { estimateNumber: 'EST-0042' })).isError).toBe(true);
  for (const args of [{}, { estimateNumber: '42' }, { estimateNumber: 'EST-0000' }, { estimateNumber: 'EST-2147483648' },
    { estimateNumber: 'EST-0042', workspaceId: claims.workspace }, { estimateNumber: 'EST-0042', revision: 1 }]) {
    expect((await invoke(handle, token, args)).isError).toBe(true);
  }
  expect(findEstimate).not.toHaveBeenCalled();

  const id = '40000000-0000-4000-8000-000000000004';
  const estimate = { number: 'EST-0042', revision: 2, status: 'draft', totalCents: null, currency: 'USD', validUntil: null };
  findEstimate.mockResolvedValueOnce({ id, ...estimate });
  const result = await invoke(handle, token, { estimateNumber: ' est-0042 ' });
  expect(JSON.parse(result.content[0].text)).toEqual({
    ...estimate, estimateUrl: `${origin}/estimates/${id}?workspace=${claims.workspace}`,
  });
  expect(findEstimate).toHaveBeenCalledWith({}, expect.objectContaining({ workspace: claims.workspace, grants: {
    ...claims.grants, 'estimates.read': 'assigned_job',
  } }), permissionIds, { estimateNumber: 'est-0042' });
});

it('gates the estimate revision review and confirmation separately from ordinary draft grants', async () => {
  const sourceId = '40000000-0000-4000-8000-000000000004';
  const draftId = '40000000-0000-4000-8000-000000000005';
  const reviewId = '40000000-0000-4000-8000-000000000006';
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, permissionIds.filter(id => id !== 'estimates.create'));
  const grants = { ...claims.grants, 'estimates.read': 'workspace', 'estimates.create': 'workspace', 'estimates.update': 'workspace' } as const;
  const legacy = await issue({ grants });
  const token = await issue({ grants: { ...grants, 'estimates.revision.draft': 'assigned_job' } });
  const prepare = 'prepare_estimate_revision_draft';
  const confirm = 'confirm_estimate_revision_draft';
  const reviewArgs = { estimateNumber: 'EST-0042', revision: 2 };
  const confirmArgs = { estimateId: sourceId, expectedVersion: 3, reviewId, confirmation: 'revise' };
  async function invoke(handler: typeof handle, bearer: string, name?: string, args?: object) {
    return (await (await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name ? 'tools/call' : 'tools/list',
        params: name ? { name, arguments: args } : {} }),
    }))).json()).result;
  }
  for (const [handler, bearer] of [[handle, legacy], [disabled, token]] as const) {
    const names = (await invoke(handler, bearer)).tools.map(({ name }: { name: string }) => name);
    expect(names).not.toContain(prepare);
    expect(names).not.toContain(confirm);
    expect((await invoke(handler, bearer, confirm, confirmArgs)).isError).toBe(true);
  }
  const names = (await invoke(handle, token)).tools.map(({ name }: { name: string }) => name);
  expect(names).toEqual(expect.arrayContaining([prepare, confirm]));
  expect(names).not.toContain('get_estimate_revision_draft');
  expect(names).not.toContain('update_estimate_revision_draft');
  prepareEstimateRevision.mockResolvedValueOnce({ id: sourceId, version: 3, reviewId, action: 'create' });
  confirmEstimateRevision.mockResolvedValueOnce({ id: draftId, number: 'EST-0042', revision: 3, version: 1 });
  const prepared = await invoke(handle, token, prepare, reviewArgs);
  const saved = await invoke(handle, token, confirm, confirmArgs);
  expect(JSON.parse(prepared.content[0].text)).toMatchObject({
    reviewId, version: 3, estimateUrl: `${origin}/estimates/${sourceId}?workspace=${claims.workspace}`,
  });
  expect(JSON.parse(saved.content[0].text)).toMatchObject({
    version: 1, revision: 3, estimateUrl: `${origin}/estimates/${draftId}?workspace=${claims.workspace}`,
  });
  expect(confirmEstimateRevision).toHaveBeenCalledTimes(1);

  const detailName = 'get_estimate_revision_draft';
  const updateName = 'update_estimate_revision_draft';
  const detailArgs = { estimateNumber: 'EST-0042', revision: 3 };
  const updateArgs = { estimateId: draftId, expectedVersion: 1, submissionId: reviewId, fields: { scope: 'Updated scope' } };
  const detailOnly = await issue({ grants: {
    ...claims.grants, 'estimates.read': 'workspace', 'estimates.revision.detail': 'assigned_job',
  } });
  const editOnly = await issue({ grants: {
    ...claims.grants, 'estimates.read': 'workspace', 'estimates.revision.update': 'assigned_job',
  } });
  const disabledEdit = createMcpHandler({} as Knex, provider, permissionIds.filter(id => id !== 'estimates.update'));
  const discovery = (await invoke(handle, detailOnly)).tools;
  expect(discovery).toContainEqual(expect.objectContaining({
    name: detailName, annotations: expect.objectContaining({ readOnlyHint: true }),
  }));
  expect(discovery).not.toContainEqual(expect.objectContaining({ name: updateName }));
  expect((await invoke(handle, detailOnly, updateName, updateArgs)).isError).toBe(true);
  expect((await invoke(handle, editOnly, detailName, detailArgs)).isError).toBe(true);
  expect((await invoke(disabledEdit, editOnly, updateName, updateArgs)).isError).toBe(true);
  expect((await invoke(handle, token, updateName, updateArgs)).isError).toBe(true);
  readEstimateRevision.mockResolvedValueOnce({ id: draftId, number: 'EST-0042', revision: 3, version: 1 });
  updateEstimateRevision.mockResolvedValueOnce({ id: draftId, number: 'EST-0042', revision: 3, version: 2 });
  const detail = await invoke(disabled, detailOnly, detailName, detailArgs);
  const edited = await invoke(disabled, editOnly, updateName, updateArgs);
  for (const [result, version] of [[detail, 1], [edited, 2]]) {
    expect(JSON.parse(result.content[0].text)).toMatchObject({
      revision: 3, version, estimateUrl: `${origin}/estimates/${draftId}?workspace=${claims.workspace}`,
    });
  }
  expect(updateEstimateRevision).toHaveBeenCalledTimes(1);
});

it('exposes document action previews only with their accepted grants and returns workspace-bound staff links', async () => {
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const base = { ...claims.grants, 'estimates.read': 'workspace', 'invoices.read': 'workspace' } as const;
  const legacy = await issue({ grants: base });
  const accepted = await issue({ grants: { ...base, 'estimates.action.handoff': 'workspace', 'invoices.action.handoff': 'workspace' } });
  const invoiceOnly = await issue({ grants: { ...base, 'invoices.action.handoff': 'workspace' } });
  async function invoke(bearer: string, name?: string, args?: object) {
    return (await (await handle(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name ? 'tools/call' : 'tools/list',
        params: name ? { name, arguments: args } : {} }),
    }))).json()).result;
  }
  const id = '40000000-0000-4000-8000-000000000004';
  const estimateName = 'review_estimate_action', invoiceName = 'review_invoice_action';
  const estimateArgs = { estimateNumber: 'EST-0004', revision: 2, action: 'publish' };
  const invoiceArgs = { operation: { invoiceNumber: 'INV-0004', action: 'reverse_payment' } };
  expect((await invoke(legacy, invoiceName, invoiceArgs)).isError).toBe(true);
  expect((await invoke(invoiceOnly, estimateName, estimateArgs)).isError).toBe(true);
  expect(reviewInvoiceAction).not.toHaveBeenCalled();
  expect(reviewEstimateAction).not.toHaveBeenCalled();
  const discovery = await invoke(accepted);
  for (const name of [estimateName, invoiceName])
    expect(discovery.tools).toContainEqual(expect.objectContaining({ name, annotations: { readOnlyHint: true, openWorldHint: false } }));

  reviewEstimateAction.mockResolvedValueOnce({ id, revision: 2, path: `/estimates/${id}` });
  reviewInvoiceAction.mockResolvedValueOnce({ id, path: `/invoices/${id}/payment` });
  const estimate = await invoke(accepted, estimateName, estimateArgs);
  const invoice = await invoke(invoiceOnly, invoiceName, invoiceArgs);
  expect(JSON.parse(estimate.content[0].text)).toEqual({ id, revision: 2, salesMoraUrl: `${origin}/estimates/${id}?workspace=${claims.workspace}` });
  expect(JSON.parse(invoice.content[0].text)).toEqual({ id, salesMoraUrl: `${origin}/invoices/${id}/payment?workspace=${claims.workspace}` });
});

it('requires refreshed consent for change-order tools and returns signed-in order links', async () => {
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const base = { ...claims.grants, 'estimates.read': 'workspace', 'invoices.read': 'workspace' } as const;
  const legacy = await issue({ grants: base });
  const current = await issue({ grants: { ...base, 'estimates.changeOrders.detail': 'workspace',
    'estimates.changeOrders.create': 'workspace', 'invoices.changeOrders.detail': 'workspace' } });
  const list = 'list_estimate_change_orders';
  const args = { estimateNumber: 'EST-0004', revision: 1 };
  async function invoke(bearer: string, name?: string) {
    return (await (await handle(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name ? 'tools/call' : 'tools/list',
        params: name ? { name, arguments: args } : {} }),
    }))).json()).result;
  }
  expect((await invoke(legacy, list)).isError).toBe(true);
  expect(listEstimateChangeOrders).not.toHaveBeenCalled();
  const tools = (await invoke(current)).tools;
  expect(tools).toContainEqual(expect.objectContaining({ name: list, annotations: expect.objectContaining({ readOnlyHint: true }) }));
  expect(tools).toContainEqual(expect.objectContaining({ name: 'create_estimate_change_order_draft',
    annotations: expect.objectContaining({ readOnlyHint: false }) }));
  expect(tools).toContainEqual(expect.objectContaining({ name: 'get_invoice_change_order_coverage' }));
  expect(tools).not.toContainEqual(expect.objectContaining({ name: 'update_estimate_change_order_draft' }));
  const id = '40000000-0000-4000-8000-000000000004';
  listEstimateChangeOrders.mockResolvedValueOnce({ path: `/estimates/${id}`, agreedTotalCents: 40000,
    orders: [{ number: 'CO-01', path: `/estimates/${id}/change-orders/${id}` }] });
  const response = await invoke(current, list);
  expect(JSON.parse(response.content[0].text)).toMatchObject({
    agreedTotalCents: 40000,
    orders: [{ number: 'CO-01', changeOrderUrl: `${origin}/estimates/${id}/change-orders/${id}?workspace=${claims.workspace}` }],
  });
});

it('discovers the first batch tools only with their accepted grants and links to signed-in records', async () => {
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const enabled = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, permissionIds.filter(key => key !== 'estimates.archive' && key !== 'invoices.create'));
  const base = { ...claims.grants, 'estimates.read': 'workspace', 'invoices.read': 'workspace',
    'customers.read': 'workspace', 'workorders.read': 'assigned_job' } as const;
  const legacy = await issue({ grants: base });
  const token = await issue({ grants: { ...base, 'estimates.search': 'workspace', 'estimates.history': 'workspace',
    'estimates.archive': 'workspace', 'invoices.issued.detail': 'workspace', 'invoices.conversion.handoff': 'workspace',
    'workorders.operational.detail': 'assigned_job' } });
  const names = ['search_estimates', 'list_estimate_revisions', 'prepare_estimate_archive', 'confirm_estimate_archive',
    'search_issued_invoices', 'get_issued_invoice', 'open_invoice_conversion', 'search_work_orders', 'get_work_order'];
  async function invoke(handler: typeof enabled, bearer: string, name?: string, args?: object) {
    return (await (await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name ? 'tools/call' : 'tools/list',
        params: name ? { name, arguments: args } : {} }),
    }))).json()).result;
  }
  const legacyNames = (await invoke(enabled, legacy)).tools.map(({ name }: { name: string }) => name);
  for (const name of names) expect(legacyNames).not.toContain(name);
  const discovery = (await invoke(enabled, token)).tools;
  expect(discovery.map(({ name }: { name: string }) => name)).toEqual(expect.arrayContaining(names));
  expect(discovery).toContainEqual(expect.objectContaining({ name: 'open_invoice_conversion',
    annotations: expect.objectContaining({ readOnlyHint: true }) }));
  const id = '40000000-0000-4000-8000-000000000004';
  expect((await invoke(disabled, token, 'confirm_estimate_archive', {})).isError).toBe(true);
  expect((await invoke(disabled, token, 'open_invoice_conversion', { estimateId: id })).isError).toBe(true);
  expect(confirmEstimateArchive).not.toHaveBeenCalled();
  searchEstimates.mockResolvedValueOnce({ rows: [{ id, revision: 2 }], hasMore: false });
  const search = await invoke(enabled, token, 'search_estimates', { search: 'EST-0004' });
  expect(JSON.parse(search.content[0].text)).toEqual({
    rows: [{ id, revision: 2, estimateUrl: `${origin}/estimates/${id}?workspace=${claims.workspace}` }], hasMore: false,
  });
  const issued = { id, number: 'INV-0001', status: 'overdue' };
  const issuedLink = { ...issued, invoiceUrl: `${origin}/invoices/${id}/review?workspace=${claims.workspace}` };
  searchIssuedInvoices.mockResolvedValueOnce({ rows: [issued], hasMore: false });
  readIssuedInvoice.mockResolvedValueOnce(issued);
  const issuedSearch = await invoke(enabled, token, 'search_issued_invoices', { search: 'INV-0001' });
  const issuedDetail = await invoke(enabled, token, 'get_issued_invoice', { invoiceNumber: 'INV-0001' });
  expect(JSON.parse(issuedSearch.content[0].text)).toEqual({ rows: [issuedLink], hasMore: false });
  expect(JSON.parse(issuedDetail.content[0].text)).toEqual(issuedLink);
  openInvoiceConversion.mockResolvedValueOnce({ id, number: 'EST-0004' });
  const handoff = await invoke(enabled, token, 'open_invoice_conversion', { estimateId: id });
  expect(JSON.parse(handoff.content[0].text)).toMatchObject({
    number: 'EST-0004', conversionUrl: `${origin}/invoices/new?workspace=${claims.workspace}`,
  });
});

it('gates field operations on signed capabilities and returns a workspace-bound handoff', async () => {
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handler = createMcpHandler({} as Knex, provider, permissionIds);
  const old = await issue({ grants: { ...claims.grants, 'jobs.read': 'workspace' } });
  const accepted = await issue({ grants: {
    ...claims.grants, 'jobs.read': 'workspace', 'jobs.complete': 'workspace',
  } });
  const jobId = '40000000-0000-4000-8000-000000000004';
  async function call(bearer: string, name?: string, args = {}) {
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name ? 'tools/call' : 'tools/list',
        params: name ? { name, arguments: args } : {} }),
    }));
    return (await response.json()).result;
  }
  const names = (await call(accepted)).tools.map(({ name }: { name: string }) => name);
  expect(names).toEqual(expect.arrayContaining(['prepare_field_operation', 'confirm_field_operation']));
  expect(names).not.toContain('search_field_staff');
  expect((await call(old, 'confirm_field_operation', { reviewId: jobId, confirmation: 'confirm' })).isError).toBe(true);
  expect(confirmFieldOperation).not.toHaveBeenCalled();
  prepareFieldOperation.mockResolvedValueOnce({ state: 'handoff', reason: 'Customer workflow', path: `/jobs/${jobId}` });
  const result = await call(accepted, 'prepare_field_operation', { operation: { action: 'change_job_status', jobId, to: 'completed' } });
  expect(JSON.parse(result.content[0].text)).toEqual({
    state: 'handoff', reason: 'Customer workflow', salesMoraUrl: `${origin}/jobs/${jobId}?workspace=${claims.workspace}`,
  });
});

it('gates issued invoice lookup on the signed workspace grant and the enabled app', async () => {
  const token = await issue({ grants: { ...claims.grants, 'invoices.read': 'workspace' } });
  const leadOnly = await issue();
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, ['leads.read']);
  const invoke = async (handler: typeof handle, bearer: string, args?: object) => {
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: args ? 'tools/call' : 'tools/list',
        params: args ? { name: 'get_invoice_status', arguments: args } : {},
      }),
    }));
    return (await response.json()).result;
  };
  const tool = expect.objectContaining({ name: 'get_invoice_status', annotations: { readOnlyHint: true, openWorldHint: false } });
  expect((await invoke(handle, token)).tools).toContainEqual(tool);
  expect((await invoke(handle, leadOnly)).tools).not.toContainEqual(tool);
  expect((await invoke(disabled, token)).tools).not.toContainEqual(tool);
  expect((await invoke(handle, leadOnly, { invoiceNumber: 'INV-0042' })).isError).toBe(true);
  expect((await invoke(disabled, token, { invoiceNumber: 'INV-0042' })).isError).toBe(true);
  for (const args of [{}, { invoiceNumber: '42' }, { invoiceNumber: 'INV-0000' }, { invoiceNumber: 'INV-2147483648' },
    { invoiceNumber: 'INV-0042', workspaceId: claims.workspace }, { invoiceNumber: 'INV-0042', includeDrafts: true }]) {
    expect((await invoke(handle, token, args)).isError).toBe(true);
  }
  expect(findInvoice).not.toHaveBeenCalled();

  const id = '40000000-0000-4000-8000-000000000004';
  const invoice = { number: 'INV-0042', status: 'paid', totalCents: 2500, outstandingCents: 0, currency: 'USD', dueDate: '2026-12-17' };
  findInvoice.mockResolvedValueOnce({ id, ...invoice });
  const result = await invoke(handle, token, { invoiceNumber: ' inv-0042 ' });
  expect(JSON.parse(result.content[0].text)).toEqual({
    ...invoice, invoiceUrl: `${origin}/invoices/${id}/review?workspace=${claims.workspace}`,
  });
  expect(findInvoice).toHaveBeenCalledWith({}, expect.objectContaining({ workspace: claims.workspace, grants: {
    ...claims.grants, 'invoices.read': 'workspace',
  } }), permissionIds, { invoiceNumber: 'inv-0042' });
});
it('offers only the exact Jobs status lookup and returns the signed-in handoff', async () => {
  const token = await issue({ grants: { ...claims.grants, 'jobs.read': 'assigned' } });
  const leadOnly = await issue();
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, ['leads.read']);
  const invoke = async (handler: typeof handle, bearer: string, args?: object) => {
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: args ? 'tools/call' : 'tools/list',
        params: args ? { name: 'get_job_status', arguments: args } : {},
      }),
    }));
    return (await response.json()).result;
  };
  const tool = expect.objectContaining({ name: 'get_job_status', annotations: { readOnlyHint: true, openWorldHint: false } });
  expect((await invoke(handle, token)).tools).toContainEqual(tool);
  expect((await invoke(handle, leadOnly)).tools).not.toContainEqual(tool);
  expect((await invoke(disabled, token)).tools).not.toContainEqual(tool);
  expect((await invoke(handle, leadOnly, { jobNumber: 'J-0042' })).isError).toBe(true);
  expect((await invoke(disabled, token, { jobNumber: 'J-0042' })).isError).toBe(true);
  const id = '40000000-0000-4000-8000-000000000004';
  for (const args of [{}, { jobNumber: id }, { jobNumber: 'J-42' }, { jobNumber: 'J-004' },
    { jobNumber: 'J-0000' }, { jobNumber: 'J-2147483648' }, { jobNumber: 'J-0042', workspace: claims.workspace }]) {
    expect((await invoke(handle, token, args)).isError).toBe(true);
  }
  expect(findJob).not.toHaveBeenCalled();

  findJob.mockResolvedValueOnce({ id, number: 'J-0042', status: 'completed', title: 'Private job title' });
  const result = await invoke(handle, token, { jobNumber: ' j-0042 ' });
  expect(JSON.parse(result.content[0].text)).toEqual({
    number: 'J-0042', status: 'completed', jobUrl: `${origin}/jobs/${id}?workspace=${claims.workspace}`,
  });
  expect(findJob).toHaveBeenCalledWith({}, expect.objectContaining({ workspace: claims.workspace, grants: {
    ...claims.grants, 'jobs.read': 'assigned',
  } }), permissionIds, { jobNumber: 'j-0042' });

  findJob.mockRejectedValueOnce(new AuthorizationAccessError());
  const unavailable = await invoke(handle, token, { jobNumber: 'J-0042' });
  expect(unavailable).toMatchObject({ isError: true, content: [{ text: 'This job is unavailable to your SalesMora account.' }] });
});

it('offers only reviewed filtered Reports, manual report export and Home Intake counts', async () => {
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const base = { ...claims.grants, 'reports.read': 'assigned', 'leads.export': 'assigned', 'intake.read': 'workspace' };
  const filtered = { ...base, 'reports.leads.intake.detail': 'enabled', 'home.intake.detail': 'enabled' };
  const exportGrant = { ...filtered, 'reports.leads.export': 'assigned' };
  async function invoke(handler: typeof handle, grants: object, name?: string, arguments_: object = {}) {
    const bearer = await issue({ grants });
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name ? 'tools/call' : 'tools/list',
        params: name ? { name, arguments: arguments_ } : {} }),
    }));
    return (await response.json()).result;
  }
  const names = (result: { tools: { name: string }[] }) => result.tools.map(tool => tool.name);
  const legacy = names(await invoke(handle, base));
  expect(legacy).toContain('get_lead_intake_total');
  expect(legacy).not.toContain('get_filtered_lead_intake_total');
  expect(legacy).not.toContain('get_home_intake_review_counts');
  const reviewed = names(await invoke(handle, filtered));
  expect(reviewed).toEqual(expect.arrayContaining(['get_filtered_lead_intake_total', 'get_home_intake_review_counts']));
  expect(reviewed).not.toContain('export_lead_report');
  expect(names(await invoke(handle, exportGrant))).toContain('export_lead_report');
  const restricted = createMcpHandler({} as Knex, provider, permissionIds.filter(id => id !== 'reports.export' && id !== 'home.access'));
  const restrictedNames = names(await invoke(restricted, exportGrant));
  expect(restrictedNames).not.toContain('export_lead_report');
  expect(restrictedNames).not.toContain('get_home_intake_review_counts');

  const period = { from: '2026-12-01', to: '2026-12-14' }, stages = ['new'], sources = ['website'];
  readFilteredLeadIntake.mockResolvedValueOnce({ total: 2, period, filters: { stages, sources }, scope: 'assigned', archiveVisibility: 'excluded' });
  const total = JSON.parse((await invoke(handle, filtered, 'get_filtered_lead_intake_total', { period, stages, sources })).content[0].text);
  expect(total.total).toBe(2);
  expect(JSON.parse(new URL(total.reportUrl).searchParams.get('query')!))
    .toMatchObject({ period, filters: { stages, sources, owners: ['me'] } });
  checkLeadReportExport.mockResolvedValueOnce({ period, scope: 'assigned' });
  const handoff = JSON.parse((await invoke(handle, exportGrant, 'export_lead_report')).content[0].text);
  expect(new URL(handoff.exportUrl).pathname).toBe('/reports/leads');
  expect(handoff.scope).toBe('assigned');
  readHomeIntakeCounts.mockResolvedValueOnce({ total: 3, flaggedTotal: 2, rows: ['Private fixture'] });
  const home = JSON.parse((await invoke(handle, filtered, 'get_home_intake_review_counts')).content[0].text);
  expect(home).toEqual({ awaiting: 3, flagged: 2, intakeUrl: `${origin}/intake?workspace=${claims.workspace}` });
});

it('requires fresh Calendar and Workflows grants and keeps workflow pause separate', async () => {
  const base = { ...claims.grants, 'jobs.read': 'assigned', 'calendar.read': 'own_assigned', 'workflows.read': 'enabled' };
  const read = { ...base, 'calendar.visits.detail': 'enabled', 'workflows.detail': 'enabled' };
  const write = { ...read, 'workflows.pause': 'enabled' };
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  async function invoke(handler: typeof handle, grants: object, name?: string, parameters: object = {}) {
    const bearer = await issue({ grants });
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name ? 'tools/call' : 'tools/list',
        params: name ? { name, arguments: parameters } : {} }),
    }));
    return (await response.json()).result;
  }
  const names = (result: { tools: { name: string }[] }) => result.tools.map(tool => tool.name);
  const previous = names(await invoke(handle, base));
  expect(previous).toEqual(expect.arrayContaining(['list_my_job_visits_today', 'list_paused_workflows']));
  expect(previous).not.toContain('list_my_job_visits');
  expect(previous).not.toContain('get_workflow');
  const visible = names(await invoke(handle, read));
  expect(visible).toEqual(expect.arrayContaining(['list_my_job_visits', 'search_workflows', 'get_workflow']));
  expect(visible).not.toContain('pause_workflow');
  const writable = names(await invoke(handle, write));
  expect(writable).toContain('pause_workflow');
  expect(writable).not.toContain('resume_workflow');
  const disabled = createMcpHandler({} as Knex, provider, permissionIds.filter(id => id !== 'workflows.manage'));
  expect(names(await invoke(disabled, write))).not.toContain('pause_workflow');

  const range = { from: '2030-03-08', to: '2030-03-14' };
  const visitId = claims.connection;
  readJobVisitRange.mockResolvedValueOnce({
    ...range, timezone: 'America/New_York', hasMore: false,
    visits: [{ visitId, date: range.to, jobNumber: 'J-0042', arrivalWindow: null, location: 'Private fixture' }],
  });
  const visits = await invoke(handle, read, 'list_my_job_visits', range);
  expect(JSON.parse(visits.content[0].text).visits).toEqual([{
    date: range.to, jobNumber: 'J-0042', arrivalWindow: null,
    visitUrl: `${origin}/calendar?workspace=${claims.workspace}&date=${range.to}&person=me&recordType=job&visit=${visitId}`,
  }]);
  const command = { workflowId: claims.connection, expectedVersion: 1, submissionId: claims.workspace };
  expect((await invoke(handle, read, 'pause_workflow', command)).isError).toBe(true);
  pauseWorkflow.mockResolvedValueOnce({ id: command.workflowId, status: 'paused', version: 2 });
  const paused = await invoke(handle, write, 'pause_workflow', command);
  expect(JSON.parse(paused.content[0].text)).toEqual({
    id: command.workflowId, status: 'paused', version: 2, workflowsUrl: `${origin}/workflows?workspace=${claims.workspace}`,
  });
});

it('exposes a personal Calendar lookup only with both read grants and links to signed-in Calendar', async () => {
  const grants = { ...claims.grants, 'jobs.read': 'assigned', 'calendar.read': 'own_assigned' };
  const token = await issue({ grants });
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const invoke = async (handler: typeof handle, bearer: string, args?: object) => {
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: args ? 'tools/call' : 'tools/list',
        params: args ? { name: 'list_my_job_visits_today', arguments: args } : {},
      }),
    }));
    return (await response.json()).result;
  };
  const tool = expect.objectContaining({
    name: 'list_my_job_visits_today',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  });
  expect((await invoke(handle, token)).tools).toContainEqual(tool);
  for (const permission of ['calendar.read', 'jobs.read'] as const) {
    const missing = await issue({ grants: { ...grants, [permission]: undefined } });
    expect((await invoke(handle, missing)).tools).not.toContainEqual(tool);
    expect((await invoke(handle, missing, {})).isError).toBe(true);
    const disabled = createMcpHandler({} as Knex, provider, permissionIds.filter(id => id !== permission));
    expect((await invoke(disabled, token)).tools).not.toContainEqual(tool);
    expect((await invoke(disabled, token, {})).isError).toBe(true);
  }
  for (const args of [{ date: '2026-12-19' }, { person: 'all' }, { workspace: claims.workspace }, { limit: 100 }]) {
    expect((await invoke(handle, token, args)).isError).toBe(true);
  }
  expect(readTodayJobVisits).not.toHaveBeenCalled();

  const date = '2026-12-18', timezone = 'America/New_York';
  const visitId = '40000000-0000-4000-8000-000000000004';
  const calendarUrl = `${origin}/calendar?workspace=${claims.workspace}&date=${date}&person=me&recordType=job`;
  readTodayJobVisits.mockResolvedValueOnce({
    date, timezone, hasMore: true,
    visits: [{ visitId, jobNumber: 'J-0042', arrivalWindow: null, customerName: 'Private customer' }],
  });
  const result = await invoke(handle, token, {});
  expect(JSON.parse(result.content[0].text)).toEqual({
    date, timezone, hasMore: true, calendarUrl,
    visits: [{ jobNumber: 'J-0042', arrivalWindow: null, visitUrl: `${calendarUrl}&visit=${visitId}` }],
  });
  expect(readTodayJobVisits).toHaveBeenCalledWith({}, expect.objectContaining({ workspace: claims.workspace, grants }), permissionIds);

  readTodayJobVisits.mockResolvedValueOnce({ date, timezone, hasMore: false, visits: [] });
  const empty = await invoke(handle, token, {});
  expect(JSON.parse(empty.content[0].text)).toEqual({ date, timezone, hasMore: false, visits: [] });

  readTodayJobVisits.mockRejectedValueOnce(new AuthorizationAccessError());
  expect(await invoke(handle, token, {})).toMatchObject({ isError: true });
});

it('offers the read-only Work Orders lookup and returns only status and a signed-in link', async () => {
  const grants = { ...claims.grants, 'workorders.read': 'assigned_job' };
  const token = await issue({ grants });
  const leadOnly = await issue();
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, ['leads.read']);
  const invoke = async (handler: typeof handle, bearer: string, args?: object) => {
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: args ? 'tools/call' : 'tools/list',
        params: args ? { name: 'get_work_order_status', arguments: args } : {},
      }),
    }));
    return (await response.json()).result;
  };
  const tool = expect.objectContaining({ name: 'get_work_order_status', annotations: { readOnlyHint: true, openWorldHint: false } });
  expect((await invoke(handle, token)).tools).toContainEqual(tool);
  expect((await invoke(handle, leadOnly)).tools).not.toContainEqual(tool);
  expect((await invoke(disabled, token)).tools).not.toContainEqual(tool);
  expect((await invoke(handle, leadOnly, { workOrderNumber: 'WO-0042' })).isError).toBe(true);
  expect((await invoke(disabled, token, { workOrderNumber: 'WO-0042' })).isError).toBe(true);
  const id = '40000000-0000-4000-8000-000000000004';
  for (const args of [{}, { workOrderNumber: id }, { workOrderNumber: 'WO-42' }, { workOrderNumber: 'WO-0000' },
    { workOrderNumber: 'WO-2147483648' }, { workOrderNumber: 'WO-0042', workspace: claims.workspace }]) {
    expect((await invoke(handle, token, args)).isError).toBe(true);
  }
  expect(findWorkOrder).not.toHaveBeenCalled();

  findWorkOrder.mockResolvedValueOnce({ id, number: 'WO-10042', status: 'completed', instructions: 'Private instructions' });
  const result = await invoke(handle, token, { workOrderNumber: ' wo-10042 ' });
  expect(JSON.parse(result.content[0].text)).toEqual({
    number: 'WO-10042', status: 'completed', workOrderUrl: `${origin}/work-orders/${id}?workspace=${claims.workspace}`,
  });
  expect(findWorkOrder).toHaveBeenCalledWith({}, expect.objectContaining({ workspace: claims.workspace, grants }), permissionIds,
    { workOrderNumber: 'wo-10042' });
  findWorkOrder.mockRejectedValueOnce(new AuthorizationAccessError());
  expect(await invoke(handle, token, { workOrderNumber: 'WO-0042' })).toMatchObject({ isError: true });
});

it('offers exact SKU lookup only with signed and enabled Materials access', async () => {
  const grants = { ...claims.grants, 'materials.read': 'enabled' };
  const token = await issue({ grants });
  const leadOnly = await issue();
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, ['leads.read']);
  const name = 'get_material_by_sku';
  const invoke = async (handler: typeof handle, bearer: string, args?: object) => {
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: args ? 'tools/call' : 'tools/list',
        params: args ? { name, arguments: args } : {},
      }),
    }));
    return (await response.json()).result;
  };
  const tool = expect.objectContaining({ name, annotations: { readOnlyHint: true, openWorldHint: false } });
  expect((await invoke(handle, token)).tools).toContainEqual(tool);
  expect((await invoke(handle, leadOnly)).tools).not.toContainEqual(tool);
  expect((await invoke(disabled, token)).tools).not.toContainEqual(tool);
  expect((await invoke(handle, leadOnly, { sku: 'CP-12' })).isError).toBe(true);
  expect((await invoke(disabled, token, { sku: 'CP-12' })).isError).toBe(true);
  for (const args of [{}, { sku: '  ' }, { sku: 42 }, { sku: 'x'.repeat(81) }, { sku: 'CP-12', workspace: claims.workspace }]) {
    expect((await invoke(handle, token, args)).isError).toBe(true);
  }
  expect(findMaterial).not.toHaveBeenCalled();

  const material = { name: 'Copper pipe', sku: 'CP-12', unit: 'ft' };
  findMaterial.mockResolvedValueOnce({ ...material, priceCents: 500, supplier: 'Private supplier' });
  const result = await invoke(handle, token, { sku: '  cp-12  ' });
  expect(JSON.parse(result.content[0].text)).toEqual(material);
  expect(findMaterial).toHaveBeenCalledWith({}, expect.objectContaining({ workspace: claims.workspace, grants }), permissionIds,
    { sku: 'cp-12' });
  findMaterial.mockRejectedValueOnce(new AuthorizationAccessError());
  expect(await invoke(handle, token, { sku: 'CP-12' })).toMatchObject({ isError: true });
});

it('offers a no-argument paused list only with signed and enabled Workflows access', async () => {
  const grants = { ...claims.grants, 'workflows.read': 'enabled' };
  const token = await issue({ grants });
  const leadOnly = await issue();
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, ['leads.read']);
  const name = 'list_paused_workflows';
  const invoke = async (handler: typeof handle, bearer: string, args?: object) => {
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: args ? 'tools/call' : 'tools/list',
        params: args ? { name, arguments: args } : {},
      }),
    }));
    return (await response.json()).result;
  };
  const tool = expect.objectContaining({ name, annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false } });
  expect((await invoke(handle, token)).tools).toContainEqual(tool);
  expect((await invoke(handle, leadOnly)).tools).not.toContainEqual(tool);
  expect((await invoke(disabled, token)).tools).not.toContainEqual(tool);
  expect((await invoke(handle, leadOnly, {})).isError).toBe(true);
  expect((await invoke(disabled, token, {})).isError).toBe(true);
  for (const args of [{ workspace: claims.workspace }, { status: 'active' }]) {
    expect((await invoke(handle, token, args)).isError).toBe(true);
  }
  expect(readPausedWorkflows).not.toHaveBeenCalled();

  const paused = { workflowNames: ['Reminder', 'Reminder'], hasMore: true };
  readPausedWorkflows.mockResolvedValueOnce({ ...paused, rule: 'Private workflow rule' });
  const result = await invoke(handle, token, {});
  expect(JSON.parse(result.content[0].text)).toEqual({ ...paused, workflowsUrl: `${origin}/workflows?workspace=${claims.workspace}` });
  expect(readPausedWorkflows).toHaveBeenCalledWith({}, expect.objectContaining({ workspace: claims.workspace, grants }), permissionIds);
  readPausedWorkflows.mockRejectedValueOnce(new AuthorizationAccessError());
  expect(await invoke(handle, token, {})).toMatchObject({ isError: true });
});

it('exposes only the approved intake total and a signed-in link under the Reports gate', async () => {
  const grants = { ...claims.grants, 'reports.read': 'assigned' };
  const token = await issue({ grants });
  const leadOnly = await issue();
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, ['leads.read']);
  const name = 'get_lead_intake_total';
  const invoke = async (handler: typeof handle, bearer: string, args?: object) => {
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: args ? 'tools/call' : 'tools/list',
        params: args ? { name, arguments: args } : {},
      }),
    }));
    return (await response.json()).result;
  };
  const tool = expect.objectContaining({ name, annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false } });
  expect((await invoke(handle, token)).tools).toContainEqual(tool);
  expect((await invoke(handle, leadOnly)).tools).not.toContainEqual(tool);
  expect((await invoke(disabled, token)).tools).not.toContainEqual(tool);
  expect((await invoke(handle, leadOnly, {})).isError).toBe(true);
  expect((await invoke(disabled, token, {})).isError).toBe(true);
  for (const args of [{ workspace: claims.workspace }, { period: { from: '2026-12-01', to: '2026-12-01' } }, { includeArchived: true }]) {
    expect((await invoke(handle, token, args)).isError).toBe(true);
  }
  expect(readLeadIntakeTotal).not.toHaveBeenCalled();

  const period = { from: '2026-11-01', to: '2026-11-30' };
  const count = { total: 3, period, scope: 'assigned', archiveVisibility: 'excluded' };
  readLeadIntakeTotal.mockResolvedValueOnce({ ...count, rows: [{ name: 'Private evidence' }] });
  const result = await invoke(handle, token, {});
  const { reportUrl, ...payload } = JSON.parse(result.content[0].text);
  expect(payload).toEqual(count);
  const url = new URL(reportUrl);
  expect(url.origin + url.pathname).toBe(origin + '/reports/leads');
  expect(url.searchParams.get('workspace')).toBe(claims.workspace);
  const query = leadReportQuerySchema.parse(JSON.parse(url.searchParams.get('query')!));
  expect(query).toMatchObject({ workspaceId: claims.workspace, view: 'intake', period, filters: { owners: ['me'] } });
  expect(readLeadIntakeTotal).toHaveBeenCalledWith({}, expect.objectContaining({ workspace: claims.workspace, grants }), permissionIds);
  readLeadIntakeTotal.mockRejectedValueOnce(new AuthorizationAccessError());
  expect(await invoke(handle, token, {})).toMatchObject({ isError: true });
});

it('offers a website-only capture list with a signed workspace grant and strict arguments', async () => {
  const grants = { ...claims.grants, 'leadCapture.read': 'workspace' };
  const token = await issue({ grants });
  const leadOnly = await issue();
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, ['leads.read']);
  const name = 'list_website_capture_sources';
  const invoke = async (handler: typeof handle, bearer: string, args?: object) => {
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: 'Bearer ' + bearer },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: args ? 'tools/call' : 'tools/list',
        params: args ? { name, arguments: args } : {},
      }),
    }));
    return (await response.json()).result;
  };
  const tool = expect.objectContaining({ name, annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false } });
  expect((await invoke(handle, token)).tools).toContainEqual(tool);
  expect((await invoke(handle, leadOnly)).tools).not.toContainEqual(tool);
  expect((await invoke(disabled, token)).tools).not.toContainEqual(tool);
  expect((await invoke(handle, leadOnly, {})).isError).toBe(true);
  expect((await invoke(disabled, token, {})).isError).toBe(true);
  for (const args of [{ workspace: claims.workspace }, { type: 'gmail' }, { archived: true }]) {
    expect((await invoke(handle, token, args)).isError).toBe(true);
  }
  expect(readWebsiteSources).not.toHaveBeenCalled();

  const source = { name: 'Website inquiry form', status: 'paused' };
  readWebsiteSources.mockResolvedValueOnce({ sources: [{ ...source, metrics: { captured: 3 } }], hasMore: false });
  const result = await invoke(handle, token, {});
  expect(JSON.parse(result.content[0].text)).toEqual({ sources: [source], hasMore: false,
    leadCaptureUrl: origin + '/lead-capture?workspace=' + claims.workspace + '&type=website' });
  expect(readWebsiteSources).toHaveBeenCalledWith({}, expect.objectContaining({ workspace: claims.workspace, grants }), permissionIds);
  readWebsiteSources.mockRejectedValueOnce(new AuthorizationAccessError());
  expect((await invoke(handle, token, {})).isError).toBe(true);
});

it('gates Slack status discovery and returns only status and the workspace link', async () => {
  const grants = { ...claims.grants, 'integrations.read': 'enabled' };
  const token = await issue({ grants });
  const leadOnly = await issue();
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, ['leads.read']);
  const name = 'get_slack_integration_status';
  const invoke = async (handler: typeof handle, bearer: string, args?: object) => {
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: 'Bearer ' + bearer },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: args ? 'tools/call' : 'tools/list', params: args ? { name, arguments: args } : {} }),
    }));
    return (await response.json()).result;
  };
  const tool = expect.objectContaining({ name, annotations: { readOnlyHint: true, openWorldHint: false } });
  expect((await invoke(handle, token)).tools).toContainEqual(tool);
  expect((await invoke(handle, leadOnly)).tools).not.toContainEqual(tool);
  expect((await invoke(disabled, token)).tools).not.toContainEqual(tool);
  expect((await invoke(handle, leadOnly, {})).isError).toBe(true);
  expect((await invoke(disabled, token, {})).isError).toBe(true);
  expect((await invoke(handle, token, { workspace: claims.workspace })).isError).toBe(true);
  expect(readSlackStatus).not.toHaveBeenCalled();
  readSlackStatus.mockResolvedValueOnce('unavailable');
  const result = await invoke(handle, token, {});
  expect(JSON.parse(result.content[0].text)).toEqual({ status: 'unavailable', integrationsUrl: origin + '/integrations?workspace=' + claims.workspace + '&integration=slack' });
  readSlackStatus.mockRejectedValueOnce(new AuthorizationAccessError());
  expect((await invoke(handle, token, {})).isError).toBe(true);
});

it('requires reviewed setup-status access and returns only the selected provider, status and signed-in link', async () => {
  const base = { ...claims.grants, 'integrations.read': 'enabled' };
  const reviewed = { ...base, 'integrations.setup.detail': 'enabled' };
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, permissionIds.filter(id => id !== 'integrations.read'));
  const name = 'get_integration_setup_status';
  async function invoke(handler: typeof handle, grants: object, args?: object) {
    const bearer = await issue({ grants });
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: 'Bearer ' + bearer },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: args ? 'tools/call' : 'tools/list', params: args ? { name, arguments: args } : {} }),
    }));
    return (await response.json()).result;
  }
  const legacy = (await invoke(handle, base)).tools.map((tool: { name: string }) => tool.name);
  expect(legacy).toContain('get_slack_integration_status');
  expect(legacy).not.toContain(name);
  expect((await invoke(handle, reviewed)).tools).toContainEqual(expect.objectContaining({
    name, annotations: { readOnlyHint: true, openWorldHint: false },
  }));
  expect((await invoke(disabled, reviewed, { provider: 'quickbooks' })).isError).toBe(true);
  expect(readIntegrationSetupStatus).not.toHaveBeenCalled();
  readIntegrationSetupStatus.mockResolvedValueOnce({
    provider: 'quickbooks', status: 'disabled', calendarId: 'private fixture', accountName: 'private fixture',
  });
  const result = await invoke(handle, reviewed, { provider: 'quickbooks' });
  expect(JSON.parse(result.content[0].text)).toEqual({
    provider: 'quickbooks', status: 'disabled', integrationsUrl: `${origin}/integrations?workspace=${claims.workspace}&integration=quickbooks`,
  });
});

it('offers the no-argument Home count only with both module grants', async () => {
  const grants = { ...claims.grants, 'home.access': 'assigned', 'jobs.read': 'assigned' };
  const token = await issue({ grants });
  const noJobs = await issue({ grants: { ...claims.grants, 'home.access': 'assigned' } });
  const noHome = await issue({ grants: { ...claims.grants, 'jobs.read': 'assigned' } });
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const name = 'get_home_job_attention_count';
  const invoke = async (bearer: string, args?: object) => {
    const response = await handle(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: 'Bearer ' + bearer },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: args ? 'tools/call' : 'tools/list', params: args ? { name, arguments: args } : {} }),
    }));
    return (await response.json()).result;
  };
  const tool = expect.objectContaining({ name, annotations: { readOnlyHint: true, openWorldHint: false } });
  expect((await invoke(token)).tools).toContainEqual(tool);
  for (const bearer of [noJobs, noHome]) {
    expect((await invoke(bearer)).tools).not.toContainEqual(tool);
    expect((await invoke(bearer, {})).isError).toBe(true);
  }
  expect((await invoke(token, { workspace: claims.workspace, date: '2026-12-18' })).isError).toBe(true);
  expect(readHomeJobAttention).not.toHaveBeenCalled();
  const count = { attention: 2, date: '2026-12-18', scope: 'assigned' };
  readHomeJobAttention.mockResolvedValueOnce({ ...count, rows: [{ name: 'Private job' }] });
  const result = await invoke(token, {});
  expect(JSON.parse(result.content[0].text)).toEqual({ ...count, homeUrl: origin + '/home?workspace=' + claims.workspace });
  readHomeJobAttention.mockRejectedValueOnce(new AuthorizationAccessError());
  expect((await invoke(token, {})).isError).toBe(true);
});

it('offers a read-only active service list only under the business-settings grant', async () => {
  const grants = { ...claims.grants, 'settings.business.read': 'enabled' };
  const token = await issue({ grants });
  const leadOnly = await issue();
  const provider = { resource, jwks: async () => Response.json({ keys }) };
  const handle = createMcpHandler({} as Knex, provider, permissionIds);
  const disabled = createMcpHandler({} as Knex, provider, ['leads.read']);
  const name = 'list_active_services';
  const invoke = async (handler: typeof handle, bearer: string, args?: object) => {
    const response = await handler(new Request(resource, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: 'Bearer ' + bearer },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: args ? 'tools/call' : 'tools/list', params: args ? { name, arguments: args } : {} }),
    }));
    return (await response.json()).result;
  };
  const tool = expect.objectContaining({ name, annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false } });
  expect((await invoke(handle, token)).tools).toContainEqual(tool);
  expect((await invoke(handle, leadOnly)).tools).not.toContainEqual(tool);
  expect((await invoke(disabled, token)).tools).not.toContainEqual(tool);
  expect((await invoke(handle, leadOnly, {})).isError).toBe(true);
  expect((await invoke(disabled, token, {})).isError).toBe(true);
  expect((await invoke(handle, token, { workspace: claims.workspace, archived: true })).isError).toBe(true);
  expect(readActiveServices).not.toHaveBeenCalled();
  readActiveServices.mockResolvedValueOnce({ serviceNames: ['Plumbing'], hasMore: true, workers: ['Private roster'] });
  const result = await invoke(handle, token, {});
  expect(JSON.parse(result.content[0].text)).toEqual({ serviceNames: ['Plumbing'], hasMore: true,
    servicesUrl: origin + '/settings/services?workspace=' + claims.workspace });
  readActiveServices.mockRejectedValueOnce(new AuthorizationAccessError());
  expect((await invoke(handle, token, {})).isError).toBe(true);
});

it.each([
  { iss: 'https://other.test' },
  { aud: origin },
  { aud: [resource, origin] },
  { application: 'other' },
  { client_id: 'different' },
  { iat: now + 60 },
  { exp: now + 901 },
  { workspace: 'other' },
  { grants: { 'leads.read': 'all' } },
  { grants: { 'leads.read': 'workspace', 'leads.delete': 'workspace' } },
  { grants: { 'leads.read': 'workspace', 'intake.read': 'assigned' } },
  { grants: { 'leads.read': 'workspace', 'customers.read': 'assigned' } },
  { grants: { 'leads.read': 'workspace', 'estimates.read': 'assigned' } },
  { grants: { 'leads.read': 'workspace', 'invoices.read': 'assigned' } },
  { grants: { 'leads.read': 'workspace', 'jobs.read': 'assigned_job' } },
  { grants: { 'leads.read': 'workspace', 'jobs.create': 'enabled' } },
  { grants: { 'leads.read': 'workspace', 'jobs.read': 'assigned', 'calendar.read': 'assigned' } },
  { grants: { 'leads.read': 'workspace', 'workorders.read': 'assigned' } },
  { grants: { 'leads.read': 'workspace', 'workorders.issue': 'enabled' } },
  { grants: { 'leads.read': 'workspace', 'materials.read': 'workspace' } },
  { grants: { 'leads.read': 'workspace', 'materials.propose': 'enabled' } },
  { grants: { 'leads.read': 'workspace', 'workflows.read': 'workspace' } },
  { grants: { 'leads.read': 'workspace', 'workflows.manage': 'enabled' } },
  { grants: { 'leads.read': 'workspace', 'reports.read': 'enabled' } },
  { grants: { 'leads.read': 'workspace', 'reports.export': 'enabled' } },
  { grants: { 'leads.read': 'workspace', 'leadCapture.read': 'assigned' } },
  { grants: { 'leads.read': 'workspace', 'integrations.read': 'workspace' } },
  { grants: { 'leads.read': 'workspace', 'home.access': 'enabled' } },
  { grants: { 'leads.read': 'workspace', 'settings.business.read': 'workspace' } },
])('rejects invalid signed claims %o', async (extra) => {
  await expect(verify(await issue(extra))).rejects.toThrow();
});
it('rejects invalid arguments and unknown tools', () => {
  for (const input of [
    { pageSize: 101 },
    { q: ' a ' },
    { page: 0 },
    { workspaceId: claims.workspace },
    { userId: 'other' },
    { grants: {} },
    { sort: 'arbitrary' },
  ])
    expect(() => parseAILeadRead('search_leads', input)).toThrow();
  expect(() => parseAILeadRead('delete_lead', {})).toThrow();
  expect(parseAILeadRead('search_leads', {}).args).toMatchObject({ pageSize: 25, page: 1 });
});
it('rejects unsupported actions, invalid changes and attempts to override identity', () => {
  const version = { leadId: claims.workspace, expectedVersion: 2, submissionId: claims.connection };
  for (const values of [{}, { ownerId: 'user' }, { stage: 'won' }, { name: '' }, { email: 'bad' }])
    expect(() => parseAILeadChange('update_lead', { ...version, values })).toThrow();
  for (const name of ['delete_lead', 'add_lead_note', 'toString', '__proto__'])
    expect(() => parseAILeadChange(name, version)).toThrow();
  for (const extra of [
    { workspaceId: claims.workspace },
    { userId: 'other' },
    { expectedVersion: 0 },
    { submissionId: 'bad' },
  ])
    expect(() => parseAILeadChange('archive_lead', { ...version, ...extra })).toThrow();
  expect(() =>
    parseAILeadChange('change_lead_stage', { ...version, to: 'won', reason: 'irrelevant' }),
  ).toThrow();
});
it('challenges missing or invalid tokens and enforces the registry on direct calls', async () => {
  const jwks = vi.fn(async () => Response.json({ keys }));
  const handle = createMcpHandler({} as Knex, { resource, jwks }, permissionIds);
  const token = await issue();
  const call = async (method: string, params: object = {}, bearer = token) =>
    handle(
      new Request(resource, {
        method: 'POST',
        headers: {
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
          ...(bearer ? { authorization: 'Bearer ' + bearer } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      }),
    );
  for (const bearer of ['', 'bad', await issue({ exp: now - 1 })]) {
    const response = await call('tools/list', {}, bearer);
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain('oauth-protected-resource/api/mcp');
  }
  const list = await (await call('tools/list')).json();
  expect(list.result.tools.map((tool: { name: string }) => tool.name)).toEqual([
    'search_leads',
    'get_lead_pipeline',
    'get_lead',
    'get_lead_notes',
  ]);
  for (const name of ['get_lead_assignees', 'delete_lead', 'search_leads']) {
    const response = await (await call('tools/call', { name, arguments: { workspaceId: 'other' } })).json();
    expect(response.result.isError).toBe(true);
  }
  const full = await issue({
    grants: {
      'leads.read': 'workspace',
      'leads.export': 'workspace',
      'leads.update': 'workspace',
      'leads.stage.update': 'workspace',
      'leads.assign': 'workspace',
      'leads.create': 'enabled',
      'leads.archive': 'workspace',
    },
  });
  const writeList = await (await call('tools/list', {}, full)).json();
  expect(
    writeList.result.tools
      .filter((tool: { annotations: { readOnlyHint: boolean } }) => !tool.annotations.readOnlyHint)
      .map((tool: { name: string }) => tool.name),
  ).toEqual([
    'create_lead',
    'update_lead',
    'assign_lead',
    'change_lead_stage',
    'archive_lead',
    'restore_lead',
  ]);
  const invoke = async (name: string, args: object, bearer: string) =>
    (await (await call('tools/call', { name, arguments: args }, bearer)).json()).result;
  for (const name of [
    'create_lead',
    'update_lead',
    'assign_lead',
    'change_lead_stage',
    'archive_lead',
    'restore_lead',
    'export_leads',
  ])
    expect((await invoke(name, {}, token)).content[0].text).toContain('unavailable');
  for (const name of ['delete_lead', 'add_lead_note'])
    expect((await invoke(name, {}, full)).isError).toBe(true);
  expect((await invoke('export_leads', { filters: {} }, full)).isError).toBe(true);
  const link = await invoke('export_leads', {}, full);
  expect(link.content[0].text).toContain(origin + '/leads?workspace=' + claims.workspace);
  expect(link.content[0].text).not.toContain(full);
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce({ rows: [], total: 0 });
  const result = await (
    await call('tools/call', { name: 'search_leads', arguments: { pageSize: 100 } })
  ).json();
  expect(JSON.parse(result.result.content[0].text).total).toBe(0);
  expect(read).toHaveBeenCalledWith(
    {},
    expect.objectContaining({ workspace: claims.workspace, sub: 'member' }),
    expect.objectContaining({ name: 'search_leads' }),
  );
  const sentinel = 'fixture customer 555-0123';
  const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')];
  try {
    read.mockRejectedValueOnce(new Error(sentinel + ' ' + token));
    const denied = await invoke('search_leads', { q: sentinel }, token);
    expect(denied.isError).toBe(true);
    expect(JSON.stringify(denied)).not.toContain(sentinel);
    expect(JSON.stringify(denied)).not.toContain(token);
    read.mockResolvedValueOnce({ rows: [sentinel.repeat(50000)] });
    const large = await invoke('search_leads', {}, token);
    expect(large.isError).toBe(true);
    expect(JSON.stringify(large)).not.toContain(sentinel);
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  } finally {
    for (const log of logs) log.mockRestore();
  }
  expect(
    (await call('tools/call', { name: 'search_leads', arguments: { q: 'a'.repeat(33000) } })).status,
  ).toBe(413);
  expect(
    (
      await handle(
        new Request(resource, {
          method: 'POST',
          headers: { origin: 'https://other.test', authorization: 'Bearer ' + token },
        }),
      )
    ).status,
  ).toBe(403);
  expect(jwks).toHaveBeenCalledTimes(1);
});

it('discovers scoped Batch 4 capabilities and returns filtered signed-in report links', async () => {
  const workspaceId = claims.workspace;
  const workflowId = '40000000-0000-4000-8000-000000000009';
  const period = { from: '2026-12-01', to: '2026-12-03' };
  const query = { workspaceId, view: 'lifecycle', period, selectedView: 'created', page: 1, pageSize: 25 };
  reportSummary.mockResolvedValue({ query, counts: { created: 3 }, canExport: true });
  workflowConfiguration.mockResolvedValue({ id: workflowId, queued: 1, held: 2 });
  const grants = {
    ...claims.grants, 'workflows.read': 'enabled', 'workflows.configuration': 'enabled',
    'reports.operations.scope': 'workspace', 'reports.jobs.summary': 'enabled',
    'leadCapture.read': 'workspace', 'leadCapture.update': 'workspace', 'leadCapture.revision.draft': 'enabled',
  };
  const bearer = await issue({ grants });
  const handler = createMcpHandler({} as Knex, { resource, jwks: async () => Response.json({ keys }) }, permissionIds);
  const rpc = async (method: string, params: object) => (await handler(new Request(resource, {
    method: 'POST',
    headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }))).json();
  const names = (await rpc('tools/list', {})).result.tools.map((tool: { name: string }) => tool.name);
  expect(names).toEqual(expect.arrayContaining(['summarize_jobs_report', 'get_workflow_configuration', 'start_website_revision']));
  expect(names).not.toContain('open_workflow_review');
  expect(names).not.toContain('export_materials');
  const result = (await rpc('tools/call', { name: 'summarize_jobs_report', arguments: { period } })).result;
  const output = JSON.parse(result.content[0].text);
  const link = new URL(output.reportUrl);
  expect(link.pathname).toBe('/reports/jobs');
  expect(link.searchParams.get('workspace')).toBe(workspaceId);
  expect(JSON.parse(link.searchParams.get('query')!)).toEqual(query);
  expect(output.manualExportUrl).toBe(output.reportUrl);
  const workflow = JSON.parse((await rpc('tools/call', { name: 'get_workflow_configuration',
    arguments: { workflowId } })).result.content[0].text);
  expect(workflow.workflowsUrl).toBe(`${origin}/workflows?workspace=${workspaceId}`);
  expect(workflow.held).toBe(2);
});
