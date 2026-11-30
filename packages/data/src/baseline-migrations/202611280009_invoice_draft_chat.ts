import type { Knex } from "knex";

export async function up(db: Knex) {
  const families = `'action','estimateDraft','estimateSharing','estimateDecision','estimateDraftAction',
    'estimateVoid','estimateArchive','estimateDraftDelete','estimateConversion','calendar',
    'captureSetup','captureSource','customer','workOrder','material','workflow','invoiceVoid','invoicePayment','invoiceIssue','invoiceSend','invoiceConversion','invoiceDraft'`;
  await db.raw(`ALTER TABLE "chatTurns" DROP CONSTRAINT chat_turn_proposal_families,
    ADD CONSTRAINT chat_turn_proposal_families CHECK ("proposalFamilies" IS NULL OR (
      jsonb_typeof("proposalFamilies") = 'array' AND "proposalFamilies" <@
      '["calendar","captureSource","captureSetup","estimateDraft","estimateSharing","estimateDecision","estimateDraftAction","estimateVoid","estimateArchive","estimateDraftDelete","estimateConversion","action","customer","workOrder","material","workflow","invoiceVoid","invoicePayment","invoiceIssue","invoiceSend","invoiceConversion","invoiceDraft"]'::jsonb))`);
  await db.raw(`ALTER TABLE "chatProposals" DROP CONSTRAINT chat_proposal_family,
    ADD CONSTRAINT chat_proposal_family CHECK (family IN (${families}))`);
  await db.raw(`ALTER TABLE "chatProposalAudit" DROP CONSTRAINT chat_proposal_audit_family,
    ADD CONSTRAINT chat_proposal_audit_family CHECK (family IN (${families}))`);
  await db.raw(`CREATE UNIQUE INDEX chat_invoice_draft_pending_family
    ON "chatProposals" ("workspaceId","userId","threadId",family)
    WHERE state='pending' AND family='invoiceDraft'`);
}

export async function down() {
  throw new Error("Invoice assistant proposal migrations are forward-only.");
}
