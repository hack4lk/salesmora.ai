import {
  invoiceIssuedSnapshotSchema, leadSchema,
  type InvoiceIssuanceContent, type InvoiceIssuedSnapshot,
} from "@salesmora/contracts";
import { calculateEstimateTotals } from "../estimates/totals";

export function invoiceIssuanceAmounts(content: InvoiceIssuanceContent) {
  const result = calculateEstimateTotals({ ...content, deposit: { type: "none" } });
  const { items, discountCents, taxCents, totalCents } = result;
  if (items.error || items.subtotalCents === null || discountCents === null || taxCents === null ||
      totalCents === null || Object.keys(result.errors).length) return null;
  const lineAmountsCents: number[] = [];
  for (const line of items.items) {
    if (!line || line.amountCents === null || Object.keys(line.errors).length) return null;
    lineAmountsCents.push(line.amountCents);
  }
  if (lineAmountsCents.length !== content.items.length) return null;
  return { lineAmountsCents, subtotalCents: items.subtotalCents, discountCents, taxCents, totalCents };
}

export const invoiceBusinessProfileIssue = "Complete the business name, address, phone and reply-to email in Settings.";

/** Completeness checks supplement schema validation; issuing must also verify current authorization and review. */
export function invoiceIssuanceIssues(content: InvoiceIssuanceContent): string[] {
  const issues: string[] = [];
  const business = content.business;
  if (!content.name.trim()) issues.push("Provide the invoice name.");
  if (!business.name.trim() || !business.address.trim() || !business.phone.trim() ||
      !business.email.trim() || !leadSchema.shape.email.safeParse(business.email).success) {
    issues.push(invoiceBusinessProfileIssue);
  }
  if (!content.recipientName.trim()) issues.push("Provide the customer name.");
  if (!leadSchema.shape.email.safeParse(content.recipientEmail).success) issues.push("Correct the customer email.");
  if (business.requireServiceAddress && !content.serviceAddress.trim()) issues.push("Provide the service address.");
  if (content.dueDate < content.issueDate) issues.push("Choose a due date on or after the issue date.");
  if (!invoiceIssuanceAmounts(content)) issues.push("Complete the line items, discount and tax.");
  return issues;
}

/** Never reconstruct invalid issued paper from current Draft or profile data. */
export function validInvoiceIssuedSnapshot(raw: unknown): InvoiceIssuedSnapshot | null {
  const parsed = invoiceIssuedSnapshotSchema.safeParse(raw);
  if (!parsed.success || !parsed.data.content.number.trim() || invoiceIssuanceIssues(parsed.data.content).length) return null;
  const expected = invoiceIssuanceAmounts(parsed.data.content);
  if (!expected) return null;
  const actual = parsed.data.amounts;
  if ((["subtotalCents", "discountCents", "taxCents", "totalCents"] as const)
    .some(key => actual[key] !== expected[key]) || actual.lineAmountsCents.length !== expected.lineAmountsCents.length ||
    expected.lineAmountsCents.some((value, index) => actual.lineAmountsCents[index] !== value)) return null;
  return parsed.data;
}
