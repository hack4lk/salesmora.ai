import { createHash } from 'node:crypto';
import knex, { type Knex } from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { aiInvoiceLookupSchema, invoiceIssuedSnapshotSchema, permissionIds, type AIReadAuthority, type PermissionId } from '@salesmora/contracts';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import { AuthorizationAccessError } from '../authorization/store';
import { lookupAIInvoice } from './payments';

const authorizeRead = vi.hoisted(() => vi.fn());
vi.mock('../authorization/store', async (importOriginal) => ({
  ...await importOriginal<typeof import('../authorization/store')>(),
  withCurrentWorkspaceRead: authorizeRead,
}));

const db = knex({ client: 'pg' });
const workspace = '40000000-0000-4000-8000-000000000001';
const id = '40000000-0000-4000-8000-000000000002';
const authority: AIReadAuthority = {
  sub: 'owner', workspace, grants: { 'leads.read': 'workspace', 'invoices.read': 'workspace' },
};
const input = aiInvoiceLookupSchema.parse({ invoiceNumber: 'inv-0042' });
const day = '2026-12-17';
const recorded = { id: 'payment', action: 'recorded', amountCents: '7500', reversesEventId: null, reason: null, paymentDate: day };
const reversal = { id: 'reversal', action: 'reversed', amountCents: '7500', reversesEventId: 'payment', reason: 'Private reason', paymentDate: null };

function useWorkspaceRead(enabledPermissions: readonly PermissionId[] = permissionIds) {
  authorizeRead.mockImplementation((_, identity, _enabled, read) => read(db, {
    ...identity,
    ownerUserId: 'owner',
    membership: { ...identity, role: 'owner' },
    enabledPermissions,
    policy: createDefaultWorkspacePolicy(workspace),
  }));
}

function issuance(dueDate: string, totalCents: number) {
  const snapshot = invoiceIssuedSnapshotSchema.parse({
    formatVersion: 1,
    content: {
      name: 'Synthetic invoice', number: 'INV-0042', recipientName: 'Synthetic recipient',
      recipientEmail: 'private@example.test', serviceAddress: '', issueDate: '2026-12-01', dueDate,
      business: { name: 'Synthetic business', address: '123 Main St', phone: '555-0100', email: 'business@example.test', licenseLine: '', logoPath: null, requireServiceAddress: false },
      items: [{ description: 'Private item', quantity: '1', unitPrice: '75', taxable: false, included: false, unit: '' }],
      preparedBy: '', scope: '', message: '', paymentTerms: '', termsNote: '', taxRate: '0',
      discount: totalCents ? { type: 'none' } : { type: 'percent', value: '100' },
    },
    amounts: { lineAmountsCents: [7500], subtotalCents: 7500, discountCents: 7500 - totalCents, taxCents: 0, totalCents },
  });
  return { invoiceId: id, number: 42, snapshot, snapshotHash: createHash('sha256').update(JSON.stringify(snapshot)).digest('hex') };
}

afterEach(() => {
  vi.restoreAllMocks();
  authorizeRead.mockReset();
});

it('requires both the signed and live permissions before accessing invoice data', async () => {
  await expect(lookupAIInvoice(db, { ...authority, grants: { 'leads.read': 'workspace' } }, permissionIds, input))
    .rejects.toThrow(AuthorizationAccessError);
  expect(authorizeRead).not.toHaveBeenCalled();
  useWorkspaceRead(permissionIds.filter(permission => permission !== 'invoices.read'));
  const runner = vi.spyOn(db.client, 'runner');
  await expect(lookupAIInvoice(db, authority, permissionIds, input)).rejects.toThrow(AuthorizationAccessError);
  expect(runner).not.toHaveBeenCalled();
});

it('denies a non-primary workspace before looking up an invoice', async () => {
  useWorkspaceRead();
  const runner = vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toContain('from "workspaces"');
      return { id, suspendedAt: null };
    },
  }));
  await expect(lookupAIInvoice(db, authority, permissionIds, input)).rejects.toThrow(AuthorizationAccessError);
  expect(runner).toHaveBeenCalledTimes(1);
});

it.each([
  { status: 'unpaid', dueDate: day, events: [], voided: false, totalCents: 7500, outstandingCents: 7500 },
  { status: 'overdue', dueDate: '2026-12-16', events: [], voided: false, totalCents: 7500, outstandingCents: 7500 },
  { status: 'paid', dueDate: day, events: [recorded], voided: false, totalCents: 7500, outstandingCents: 0 },
  { status: 'unpaid', dueDate: day, events: [reversal, recorded], voided: false, totalCents: 7500, outstandingCents: 7500 },
  { status: 'void', dueDate: day, events: [], voided: true, totalCents: 7500, outstandingCents: null },
  { status: 'noPaymentRequired', dueDate: day, events: [], voided: false, totalCents: 0, outstandingCents: 0 },
])('returns only the issued financial summary for $status with $events.length payment events', async ({ dueDate, events, voided, status, totalCents, outstandingCents }) => {
  useWorkspaceRead();
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      if (sql.includes('from "workspaces"')) return { id: workspace, suspendedAt: null };
      if (sql.includes('from "invoiceIssuances"')) {
        expect(sql).toContain('"workspaceId" = ? and "number" = ?');
        expect(bindings).toEqual([workspace, 42, 1]);
        return issuance(dueDate, totalCents);
      }
      if (sql.includes('from "invoicePaymentEvents"')) return events;
      if (sql.includes('from "invoiceVoids"')) return voided ? { id: 'void' } : undefined;
      expect(sql).toContain('clock_timestamp()');
      return { rows: [{ today: day }] };
    },
  }));
  await expect(lookupAIInvoice(db, authority, permissionIds, input)).resolves.toEqual({
    id, number: 'INV-0042', currency: 'USD', status, totalCents, outstandingCents, dueDate,
  });
});
