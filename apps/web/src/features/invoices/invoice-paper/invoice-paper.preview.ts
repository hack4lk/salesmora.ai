import {
  estimatePaymentLinkSchema,
  invoiceIssuanceReviewLogoQuerySchema,
  invoicePublicTokenSchema,
} from "@salesmora/contracts";
import { calculateEstimateTotals, type EstimateAdjustment, type EstimateItemInput } from "@salesmora/domain";
import type { DocumentPaperBusiness } from "../../documents/document-paper-header/document-paper-header";
import { estimatePaperDate, isEstimatePaperLogoPath } from "../../estimates/estimate-preview-paper/estimate-preview-paper.preview";

/** Customer-facing fields only; staff notes and catalog references are not part of this boundary. */
export type InvoicePaperContent = Readonly<{
  business: DocumentPaperBusiness;
  recipientName: string;
  recipientEmail: string;
  serviceAddress: string;
  issueDate: string;
  dueDate: string;
  preparedBy: string;
  name: string;
  scope: string;
  items: readonly Readonly<EstimateItemInput & { unit?: string }>[];
  discount: Readonly<EstimateAdjustment>;
  taxRate: string;
  message: string;
  paymentTerms: string;
  termsNote: string;
  paymentLink?: string;
}>;

export type InvoicePaperAmounts = Readonly<{
  lineAmountsCents: readonly number[];
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
}>;

export type InvoicePaperSource =
  | { state: "draft"; content: InvoicePaperContent }
  | { state: "issued"; number: string; content: InvoicePaperContent; amounts: InvoicePaperAmounts }
  | { state: "loading" | "error" | "unavailable" };

export function isInvoicePaperLogoPath(value: string): boolean {
  if (value.startsWith("/api/public/invoices/")) {
    const publicMatch = /^\/api\/public\/invoices\/([^/]+)\/logo$/.exec(value);
    return !!publicMatch && invoicePublicTokenSchema.safeParse(publicMatch[1]).success;
  }
  if (isEstimatePaperLogoPath(value)) return true;
  const match = /^\/api\/invoices\/([^/]+)\/review-logo\?version=([1-9]\d*)&reviewHash=([0-9a-f]{64})$/.exec(value);
  if (match && invoiceIssuanceReviewLogoQuerySchema.omit({ workspaceId: true }).safeParse({
    invoiceId: match[1], version: Number(match[2]), reviewHash: match[3],
  }).success) return true;
  return false;
}

/** Amount consistency is a presentation check, not authorization or issuance validation. */
export function reviewInvoicePaper(source: InvoicePaperSource) {
  if (source.state !== "draft" && source.state !== "issued") return null;
  const { content } = source;
  const calculation = calculateEstimateTotals({
    items: content.items, discount: content.discount, taxRate: content.taxRate,
    deposit: { type: "none" },
  });
  if (source.state === "issued") {
    const { amounts } = source;
    const expected = calculation.items.items;
    const matches = !!source.number.trim()
      && estimatePaymentLinkSchema.safeParse(content.paymentLink ?? "").success
      && (content.business.logoPath === null || isInvoicePaperLogoPath(content.business.logoPath))
      && (!content.issueDate || !!estimatePaperDate(content.issueDate))
      && (!content.dueDate || !!estimatePaperDate(content.dueDate))
      && calculation.items.subtotalCents !== null
      && Object.keys(calculation.errors).length === 0
      && (["subtotalCents", "discountCents", "taxCents", "totalCents"] as const).every(key => {
        const computed = key === "subtotalCents" ? calculation.items.subtotalCents : calculation[key];
        return Number.isSafeInteger(amounts[key]) && amounts[key] === computed;
      })
      && amounts.lineAmountsCents.length === expected.length
      && Array.from({ length: expected.length }, (_, index) => {
        const line = expected[index];
        return !!line && Object.keys(line.errors).length === 0
          && Number.isSafeInteger(amounts.lineAmountsCents[index])
          && amounts.lineAmountsCents[index] === line.amountCents;
      }).every(Boolean);
    if (!matches) return null;
  }
  return { content, calculation, amounts: source.state === "issued" ? source.amounts : null };
}
