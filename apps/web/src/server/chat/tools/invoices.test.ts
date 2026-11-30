import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabase, type Knex } from '@salesmora/data';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import type { AuthorizationContext } from '@salesmora/contracts';
import type { StoredTurn } from '../store';
import type { ChatToolContext } from './types';

const mocks = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('../../workspaces/store', () => ({ database: () => db }));
vi.mock('@salesmora/data', async original => ({
  ...await original<typeof import('@salesmora/data')>(), readInvoiceForAssistant: mocks.read,
}));
import { invoicesQuery } from './invoices';
import { withChatRequest } from '../request-context';

const id = '00000000-0000-4000-8000-000000000001';
const invoiceId = '00000000-0000-4000-8000-000000000002';
const identity = { userId: 'owner', workspaceId: id };
const authority: AuthorizationContext = { ...identity, ownerUserId: identity.userId,
  membership: { ...identity, role: 'owner' }, policy: createDefaultWorkspacePolicy(id),
  enabledPermissions: ['assistant.use', 'invoices.read'] };
const db = createDatabase('postgres://localhost/unused');
Object.defineProperty(db, 'isTransaction', { value: true });
const trx = db as unknown as Knex.Transaction;
let message = '';
const statements: string[] = [];
const args = (invoiceRef: string | null) => ({ request: { operation: 'get', invoiceRef } });
function turn(): StoredTurn {
  return { ...identity, id, threadId: id, clientTurnId: id, messageId: id, surfaceKey: 'invoice.detail',
    state: 'running', pageContext: {}, leadEvidence: [], leadSearchEvidence: [], sources: [],
    leadHistoryResult: null, leadDetailsResult: null, leadSearchSnapshot: null,
    requestHash: 'fictional', accessHash: 'fictional', leaseUntil: new Date(Date.now() + 120_000),
    createdAt: new Date() };
}
function context(saved: StoredTurn, signal = new AbortController().signal): ChatToolContext {
  return { identity, turnId: id, surface: 'invoice.detail', pageContext: {
    recordRefs: [{ type: 'invoice', id: invoiceId }],
  }, signal, db: trx, authority, turn: saved, enabledPermissions: authority.enabledPermissions };
}
beforeEach(() => {
  vi.clearAllMocks(); message = ''; statements.length = 0;
  mocks.read.mockResolvedValue({ id: invoiceId, number: 'INV-0001', name: 'Repair',
    status: 'issued', delivery: 'notSent', dueDate: null, totalCents: 1000 });
  vi.spyOn(db.client, 'acquireConnection').mockResolvedValue({});
  vi.spyOn(db.client, 'releaseConnection').mockResolvedValue(undefined);
  vi.spyOn(db.client, 'query').mockImplementation(async (_connection, query) => {
    if (!query || typeof query !== 'object' || !('sql' in query) || typeof query.sql !== 'string')
      throw new Error('Expected compiled query.');
    statements.push(query.sql);
    return { ...query, response: { rows: [{ text: message }], rowCount: 1, command: 'SELECT' } };
  });
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => db.destroy());

describe('invoice assistant read', () => {
  it('uses the selected invoice and stages evidence without mutating invoices', async () => {
    const saved = turn();
    await withChatRequest({ authority, turn: saved, sessionId: 'test' }, async () => {
      const result = await invoicesQuery(context(saved), args(null));
      expect(result.evidence).toMatchObject({ type: 'invoice-read', invoice: { id: invoiceId } });
      expect(saved.invoiceReadEvidence).toEqual({ ids: [invoiceId] });
    });
    expect(mocks.read).toHaveBeenCalledWith(trx, authority, invoiceId);
    expect(statements).toEqual([]);
  });
  it('allows an explicit reference only when supplied in the current message', async () => {
    const saved = turn();
    await withChatRequest({ authority, turn: saved, sessionId: 'test' }, async () => {
      expect((await invoicesQuery(context(saved), args('INV-0001'))).evidence)
        .toMatchObject({ type: 'invoice-clarification' });
      expect(mocks.read).not.toHaveBeenCalled();
      message = 'Please check INV-00010';
      expect((await invoicesQuery(context(saved), args('INV-0001'))).evidence)
        .toMatchObject({ type: 'invoice-clarification' });
      expect(mocks.read).not.toHaveBeenCalled();
      message = 'Please check inv-0001';
      expect((await invoicesQuery(context(saved), args('INV-0001'))).evidence)
        .toMatchObject({ type: 'invoice-read' });
      expect(mocks.read).toHaveBeenCalledWith(trx, authority, 'INV-0001');
    });
  });
  it('records an empty read, and cancellation never stages returned facts', async () => {
    const saved = turn();
    await withChatRequest({ authority, turn: saved, sessionId: 'test' }, async () => {
      mocks.read.mockResolvedValueOnce(null);
      expect((await invoicesQuery(context(saved), args(null))).evidence)
        .toMatchObject({ type: 'invoice-read', invoice: null });
      expect(saved.invoiceReadEvidence).toEqual({ ids: [] });
      const abort = new AbortController(); abort.abort();
      await expect(invoicesQuery(context(saved, abort.signal), args(null))).rejects.toThrow();
      expect(saved.invoiceReadEvidence).toEqual({ ids: [] });
    });
  });
});
