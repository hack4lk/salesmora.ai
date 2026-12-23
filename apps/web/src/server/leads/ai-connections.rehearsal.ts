/** Count Knex statements for native Leads services in a disposable database. */
import { aiLeadGrants } from '@salesmora/domain';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  addLeadNote,
  AuthorizationAccessError,
  LeadEditConflictError,
  LeadAssignmentConflictError,
  PlanCapacityError,
  readAILeads,
  createDatabase,
  initializeWorkspacePolicy,
  loadWorkspaceAuthorization,
} from '@salesmora/data';
import { migrateFreshBaseline } from '@salesmora/data/baseline-runner';
import {
  leadSchema,
  parseAILeadRead,
  parseAILeadChange,
  permissionIds,
  type AIReadAuthority,
  leadListQuerySchema,
  leadEditableFields,
  type UpdateLeadInput,
} from '@salesmora/contracts';

const env = fileURLToPath(new URL('../../../../../.env.local', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const connection = process.env.TEST_DATABASE_URL;
if (
  !connection ||
  !new URL(connection).pathname.endsWith('_test') ||
  connection === process.env.DATABASE_URL ||
  !['localhost', '127.0.0.1'].includes(new URL(connection).hostname)
)
  throw new Error('Use an isolated local test database.');
if (!process.env.DB_WEB_PASSWORD) throw new Error('Provision the local web runtime role first.');
const databaseName = `ai_connections_${randomUUID().replaceAll('-', '')}_test`,
  scratchURL = new URL(connection);
scratchURL.pathname = `/${databaseName}`;
const appURL = new URL(scratchURL);
appURL.username = 'salesmora_web';
appURL.password = process.env.DB_WEB_PASSWORD;
const owner = createDatabase(connection),
  db = createDatabase(scratchURL.toString());
const previousURL = process.env.DATABASE_URL,
  previousBilling = process.env.BILLING_SANDBOX_ENABLED;
let created = false;
try {
  await owner.raw('CREATE DATABASE ??', [databaseName]);
  created = true;
  await migrateFreshBaseline(db);
  process.env.DATABASE_URL = appURL.toString();
  process.env.BILLING_SANDBOX_ENABLED = 'true';
  const { createLead } = await import('./store');
  const workspaceId = randomUUID(),
    userId = `fixture-owner-${randomUUID()}`,
    fieldId = `fixture-field-${randomUUID()}`,
    timestamp = new Date();
  await db('users').insert(
    [userId, fieldId].map((id, index) => ({
      id,
      name: 'AI connection fixture',
      email: `${index}-${randomUUID()}@example.test`,
      createdAt: timestamp,
      updatedAt: timestamp,
      termsVersion: 'test',
      termsAcceptedAt: timestamp,
    })),
  );
  await db.transaction(async (trx) => {
    await trx('workspaces').insert({
      id: workspaceId,
      ownerId: userId,
      businessName: 'AI connection fixture',
      businessType: 'test',
      postalCode: '',
      serviceRange: '',
    });
    await trx('workspaceMemberships').insert([
      { workspaceId, userId, role: 'owner' },
      { workspaceId, userId: fieldId, role: 'field' },
    ]);
    await initializeWorkspacePolicy(trx, { workspaceId, userId });
    await trx('workspaceSubscriptions').insert({ workspaceId, plan: 'standard', catalogVersion: 'test' });
  });
  const input = leadSchema.parse({
    name: 'Fictional lead',
    email: 'fixture@example.test',
    phone: '',
    service: 'Repair',
    address: '',
    details: '',
    notes: '',
    source: 'website',
    stage: 'new',
    ownerId: '',
  });
  const { database } = await import('../workspaces/store');
  const { workspaceLead, workspaceLeads } = await import('./read');
  const { updateWorkspaceLead } = await import('./update');
  const { exportWorkspaceLeads } = await import('./export');
  const app = database();
  async function measure<T>(operation: string, run: () => Promise<T>) {
    let policy = 0,
      control = 0,
      other = 0;
    function count({ sql }: { sql: string }) {
      if (operation.startsWith('MCP '))
        assert.doesNotMatch(sql, /workspaceRolePolicies|aiConnections|oauth|^\s*(?:insert|update|delete)\b/i);
      if (/workspaceRolePolicies/i.test(sql)) policy++;
      else if (/^(begin|commit|savepoint|release|rollback|set local)\b/i.test(sql.trim())) control++;
      else other++;
    }
    app.on('query', count);
    try {
      const result = await run();
      if (operation.startsWith('Write ')) assert.equal(policy, 1);
      console.log({ operation, policy, control, other, total: policy + control + other });
      return result;
    } finally {
      app.removeListener('query', count);
    }
  }

  const { id } = await measure('create with assignment', () =>
    createLead(userId, workspaceId, randomUUID(), { ...input, ownerId: fieldId }),
  );
  const query = leadListQuerySchema.parse({ workspaceId, view: 'list' });
  const page = await measure('list', () => workspaceLeads(userId, query));
  assert.equal(page.rows[0]?.id, id);
  const { lead } = await measure('detail', () => workspaceLead(userId, workspaceId, id));
  assert.equal(lead.owner?.id, fieldId);
  const ownerRead: AIReadAuthority = {
    workspace: workspaceId,
    sub: userId,
    grants: { 'leads.read': 'workspace', 'leads.assign': 'workspace' },
  };
  const assigned: AIReadAuthority = {
    workspace: workspaceId,
    sub: fieldId,
    grants: { 'leads.read': 'assigned' },
  };
  const run = (name: string, args: object = {}, authority = ownerRead) =>
    readAILeads(app, authority, parseAILeadRead(name, args));
  const listed = await measure('MCP list', () => run('search_leads'));
  assert.ok('rows' in listed && listed.total === 1 && listed.rows[0].id === id);
  assert.ok(!JSON.stringify(listed).includes('canDelete'));
  const details = await measure('MCP detail', () => run('get_lead', { leadId: lead.leadNumber }));
  assert.ok('id' in details && details.id === id && details.email === lead.email);
  const roster = await measure('MCP assignees', () => run('get_lead_assignees'));
  assert.ok('total' in roster && roster.total === 2);
  await assert.rejects(run('get_lead_assignees', {}, assigned), AuthorizationAccessError);
  const values = Object.fromEntries(
    leadEditableFields.map((field) => [field, lead[field]]),
  ) as UpdateLeadInput['values'];
  await measure('update', () =>
    updateWorkspaceLead(userId, {
      workspaceId,
      leadId: id,
      submissionId: randomUUID(),
      expectedVersion: lead.version,
      values: { ...values, name: 'Updated fixture' },
    }),
  );
  await measure('CSV', async () => {
    const result = await exportWorkspaceLeads(
      userId,
      {
        workspaceId,
        filters: {
          query: '',
          stages: [],
          sources: [],
          ownerIds: [],
          created: 'any',
          from: '',
          to: '',
          attention: false,
          archived: false,
        },
      },
      new AbortController().signal,
    );
    assert.equal(result.count, 1);
    assert.match(await new Response(result.stream).text(), /Updated fixture/);
  });
  await addLeadNote(app, { workspaceId, userId }, permissionIds, {
    leadId: id,
    workspaceId,
    submissionId: randomUUID(),
    body: 'Synthetic test note',
  });
  const notes = await measure('MCP notes', () => run('get_lead_notes', { leadId: id }, assigned));
  assert.ok('rows' in notes && notes.total === 1 && JSON.stringify(notes).includes('Synthetic test note'));
  assert.ok(!JSON.stringify(notes).includes('requestHash'));
  const seed = await db('leads').where({ id }).first();
  await db('leads').insert(
    Array.from({ length: 26 }, (_, i) => ({
      ...seed,
      id: randomUUID(),
      submissionId: randomUUID(),
      ownerId: userId,
      name: 'Other ' + i,
      stage: 'contacted',
    })),
  );
  const first = await run('search_leads'),
    last = await run('search_leads', { page: 2 });
  assert.ok(
    'rows' in first &&
      'rows' in last &&
      first.total === 27 &&
      first.rows.length === 25 &&
      first.hasMore &&
      last.rows.length === 2 &&
      !last.hasMore,
  );
  assert.equal(new Set([...first.rows, ...last.rows].map((row) => row.id)).size, 27);
  const filtered = await run('search_leads', { q: 'Other', stages: ['contacted'], pageSize: 50 });
  assert.ok('total' in filtered && filtered.total === 26);
  const visible = await run('search_leads', {}, assigned);
  assert.ok('total' in visible && visible.total === 1);
  const pipeline = await measure('MCP pipeline', () => run('get_lead_pipeline', {}, assigned));
  assert.ok(
    'counts' in pipeline &&
      pipeline.counts?.find((c) => c.stage === 'new')?.count === 1 &&
      pipeline.counts?.find((c) => c.stage === 'contacted')?.count === 0,
  );
  await assert.rejects(run('search_leads', { ownerIds: [userId] }, assigned), AuthorizationAccessError);
  await assert.rejects(run('search_leads', { archived: true }, assigned), AuthorizationAccessError);
  for (const role of ['owner', 'admin', 'office', 'field']) {
    const viewer = role === 'owner' ? userId : fieldId;
    const identity = { workspaceId, userId: viewer };
    if (viewer === fieldId) await db('workspaceMemberships').where(identity).update({ role });
    const context = await loadWorkspaceAuthorization(app, identity, permissionIds);
    const scope = aiLeadGrants(context)['leads.read'];
    assert.ok(scope === 'workspace' || scope === 'assigned');
    const native = await workspaceLeads(viewer, query);
    const scoped = await run(
      'search_leads',
      {},
      {
        workspace: workspaceId,
        sub: viewer,
        grants: { 'leads.read': scope },
      },
    );
    assert.ok('rows' in scoped && scoped.rows);
    assert.equal(scoped.total, native.total, role);
    assert.deepEqual(
      scoped.rows.map((row) => row.id),
      native.rows.map((row) => row.id),
      role,
    );
  }
  const foreignId = randomUUID(),
    foreignOwner = 'foreign-' + randomUUID();
  await db('users').insert({
    ...(await db('users').where({ id: userId }).first()),
    id: foreignOwner,
    email: foreignOwner + '@example.test',
  });
  await db.transaction(async (trx) => {
    await trx('workspaces').insert({
      ...(await trx('workspaces').where({ id: workspaceId }).first()),
      id: foreignId,
      ownerId: foreignOwner,
    });
    await trx('workspaceMemberships').insert({ workspaceId: foreignId, userId: foreignOwner, role: 'owner' });
    await initializeWorkspacePolicy(trx, { workspaceId: foreignId, userId: foreignOwner });
  });
  await assert.rejects(
    run('get_lead', { leadId: id }, { ...ownerRead, workspace: foreignId, sub: foreignOwner }),
    AuthorizationAccessError,
  );
  await db('leads').where({ id }).update({ ownerId: userId });
  for (const name of ['get_lead', 'get_lead_notes'])
    await assert.rejects(run(name, { leadId: id }, assigned), AuthorizationAccessError);
  const hidden = await run('search_leads', {}, assigned);
  assert.ok('total' in hidden && hidden.total === 0);
  const { changeAILead } = await import('../ai-connections/lead-changes');
  const writer: AIReadAuthority = {
    ...ownerRead,
    grants: {
      ...ownerRead.grants,
      'leads.update': 'workspace',
      'leads.create': 'enabled',
      'leads.archive': 'workspace',
      'leads.stage.update': 'workspace',
    },
  };
  const fieldWriter: AIReadAuthority = {
    ...assigned,
    grants: { ...assigned.grants, 'leads.update': 'assigned' },
  };
  const write = async (name: string, args: object, actor = writer) =>
    changeAILead(app, actor, parseAILeadChange(name, args), permissionIds);
  const create = { submissionId: randomUUID(), lead: { ...input, ownerId: fieldId } };
  const saved = await measure('Write create with assignment', () => write('create_lead', create));
  assert.ok('id' in saved && saved.created);
  assert.deepEqual(await write('create_lead', create), { id: saved.id, created: false });
  await assert.rejects(write('create_lead', { ...create, lead: { ...input, name: 'Different' } }));
  const action = (expectedVersion: number) => ({
    leadId: saved.id,
    submissionId: randomUUID(),
    expectedVersion,
  });
  const edit = { ...action(2), values: { phone: '555-0100' } };
  assert.deepEqual(await measure('Write update', () => write('update_lead', edit, fieldWriter)), {
    version: 3,
  });
  assert.deepEqual(await write('update_lead', edit, fieldWriter), { version: 3 });
  assert.equal((await db('leads').where({ id: saved.id }).first()).email, input.email);
  await assert.rejects(
    write('update_lead', { ...edit, values: { phone: '555-0101' } }),
    LeadEditConflictError,
  );
  await assert.rejects(write('update_lead', { ...edit, submissionId: randomUUID() }), LeadEditConflictError);
  await assert.rejects(
    write('assign_lead', { ...action(3), ownerId: foreignOwner }),
    LeadAssignmentConflictError,
  );
  await assert.rejects(
    write('archive_lead', action(3), { ...writer, sub: fieldId }),
    AuthorizationAccessError,
  );
  await assert.rejects(
    write('update_lead', edit, { ...writer, workspace: foreignId, sub: foreignOwner }),
    AuthorizationAccessError,
  );
  await assert.rejects(write('update_lead', edit, { ...fieldWriter, sub: userId }), AuthorizationAccessError);
  const assign = { ...action(3), ownerId: userId };
  assert.deepEqual(await measure('Write assign', () => write('assign_lead', assign)), { version: 4 });
  await assert.rejects(
    write('update_lead', { ...edit, ...action(4) }, fieldWriter),
    AuthorizationAccessError,
  );
  const stage = { ...action(4), to: 'contacted' };
  assert.deepEqual(await measure('Write stage', () => write('change_lead_stage', stage)), { version: 5 });
  assert.deepEqual(await write('change_lead_stage', stage), { version: 5 });
  for (const [name, version] of [
    ['archive_lead', 5],
    ['restore_lead', 6],
  ] as const) {
    const args = action(version);
    const result = await measure('Write ' + name, () => write(name, args));
    assert.deepEqual(result, { version: version + 1, archived: version === 5 });
    assert.deepEqual(await write(name, args), result);
  }
  await db('workspaceLeadAdmissions').insert(
    Array.from({ length: 1000 }, () => ({ workspaceId, leadId: randomUUID() })),
  );
  await assert.rejects(write('create_lead', { ...create, submissionId: randomUUID() }), PlanCapacityError);
  assert.deepEqual(await write('create_lead', create), { id: saved.id, created: false });
  console.log('PASS MCP changes, scoped access, conflict handling, retries and lead limit.');
  await db('workspaces')
    .where({ id: workspaceId })
    .update({ suspendedAt: new Date(), suspendedReason: 'Fixture' });
  await assert.rejects(run('search_leads'), AuthorizationAccessError);
  console.log(
    'PASS Leads visibility, filters, pagination, notes, tenant isolation, reassignment and suspension.',
  );
} finally {
  const globalStore = globalThis as typeof globalThis & {
    workspaceDatabase?: ReturnType<typeof createDatabase>;
  };
  if (globalStore.workspaceDatabase) {
    await globalStore.workspaceDatabase.destroy();
    delete globalStore.workspaceDatabase;
  }
  if (previousURL === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = previousURL;
  if (previousBilling === undefined) delete process.env.BILLING_SANDBOX_ENABLED;
  else process.env.BILLING_SANDBOX_ENABLED = previousBilling;
  await db.destroy();
  if (created) await owner.raw('DROP DATABASE ??', [databaseName]);
  await owner.destroy();
}
