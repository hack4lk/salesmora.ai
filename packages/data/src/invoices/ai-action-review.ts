import type { Knex } from 'knex';
import { aiInvoiceDraftInputs, type AIReadAuthority, type PermissionId } from '@salesmora/contracts';
import { resolveAuthorizedCollectionScope } from '@salesmora/domain';
import { AuthorizationAccessError, withCurrentWorkspaceRead } from '../authorization/store';
import { invoiceAssistantWorkspaceAllowed } from './assistant-workspace';
import { canQueueInvoiceEmail } from './delivery';
import { readInvoiceIssuanceReviewInTransaction, verifyInvoiceIssuedSnapshot } from './issuance';
import { readInvoicePaymentInTransaction } from './payments';
import { readInvoiceVoidInTransaction } from './void';

const effects = {
  issue: 'Issuing assigns the invoice number and freezes the invoice. In SalesMora, you can also choose to send it or set up Square checkout when available.',
  send: 'Sending queues customer email and can create a public invoice link.',
  resend: 'Resending queues another customer email for the issued invoice.',
  record_payment: 'Recording a payment updates the payment history and invoice status.',
  correct_payment: 'To correct a recorded payment, review its reversal and record the corrected payment in SalesMora.',
  reverse_payment: 'Reversing a payment adds a reversal to the payment history and changes the invoice status.',
  void: 'Voiding changes the invoice status, stops queued delivery, and revokes its public link.',
};

type IssuedRow = { invoiceId: string; number: number; snapshot: unknown; snapshotHash: string };

export function reviewAIInvoiceAction(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const { operation } = aiInvoiceDraftInputs.review_invoice_action.parse(raw);
  const { action } = operation;
  if (authority.grants['invoices.read'] !== 'workspace' || authority.grants['invoices.action.handoff'] !== 'workspace')
    throw new AuthorizationAccessError();

  return withCurrentWorkspaceRead(db, { workspaceId: authority.workspace, userId: authority.sub }, enabled, async (trx, context) => {
    const access = resolveAuthorizedCollectionScope(context, 'invoices.read');
    if (!access.allowed || access.scope !== 'workspace' || !await invoiceAssistantWorkspaceAllowed(trx, context))
      throw new AuthorizationAccessError();
    const base = { action, currency: 'USD' as const, effect: effects[action] };

    if (operation.action === 'issue') {
      const { invoiceId } = operation;
      const { canIssue, paper, version, dueDate } = await readInvoiceIssuanceReviewInTransaction(trx, context, invoiceId);
      if (!canIssue || !paper) throw new AuthorizationAccessError();
      return { ...base, id: invoiceId, status: 'draft', version, dueDate, totalCents: paper.amounts.totalCents,
        path: `/invoices/${invoiceId}/review` };
    }

    const issuance = await trx('invoiceIssuances').where({
      workspaceId: context.workspaceId, number: Number(operation.invoiceNumber.slice(4)),
    }).first<IssuedRow>('invoiceId', 'number', 'snapshot', 'snapshotHash');
    if (!issuance) throw new AuthorizationAccessError();
    const { invoiceId } = issuance;
    const record = { workspaceId: context.workspaceId, invoiceId };

    if (action === 'void') {
      const { status, canVoid, invoiceNumber, totalCents } = await readInvoiceVoidInTransaction(trx, context, invoiceId);
      if (!canVoid || status === 'void' || status === 'paid') throw new AuthorizationAccessError();
      return { ...base, id: invoiceId, number: invoiceNumber, status, totalCents, path: `/invoices/${invoiceId}/void` };
    }
    if (action === 'send' || action === 'resend') {
      if (!await canQueueInvoiceEmail(trx, context, invoiceId) ||
          await trx('invoiceVoids').where(record).first('id') ||
          await trx('invoiceDeliveries').where({ ...record, status: 'queued' }).first('id') ||
          (action === 'resend' && !await trx('invoiceDeliveries').where(record).first('id')))
        throw new AuthorizationAccessError();
      const { content, amounts } = verifyInvoiceIssuedSnapshot(issuance.snapshot, issuance.number, issuance.snapshotHash);
      return { ...base, id: invoiceId, number: content.number, status: 'issued', dueDate: content.dueDate,
        totalCents: amounts.totalCents, path: `/invoices/${invoiceId}/review` };
    }

    const { status, dueDate, canManagePayments, currentPaymentId, invoiceNumber, totalCents } =
      await readInvoicePaymentInTransaction(trx, context, invoiceId);
    const eligible = action === 'record_payment' ? !currentPaymentId : Boolean(currentPaymentId);
    if (!canManagePayments || !totalCents || !eligible) throw new AuthorizationAccessError();
    return { ...base, id: invoiceId, number: invoiceNumber, status, dueDate, totalCents, path: `/invoices/${invoiceId}/payment` };
  });
}
