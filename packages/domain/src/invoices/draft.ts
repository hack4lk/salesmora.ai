import type { InvoiceAgreedPricing, InvoiceDraftValues } from "@salesmora/contracts";
import { parseEstimateDecimal } from "../estimates/decimal";
import { calculateEstimateTotals } from "../estimates/totals";

export function initialInvoiceDraftValues(
  parent: { contactName: string; recipientEmail: string; serviceAddress: string; customer?: { name: string } | null },
  ownerId: string,
): InvoiceDraftValues & { paymentLink: string } {
  return {
    details: {
      name: "", recipientName: parent.contactName || parent.customer?.name || "",
      recipientEmail: parent.recipientEmail, serviceAddress: parent.serviceAddress, ownerId,
    },
    items: [], totals: { discount: { type: "none" }, taxRate: "0" },
    terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "" },
    scope: "", internalNotes: "", paymentLink: "",
  };
}

/** Call after parsing the Draft contract; the server must reject invalid amounts before saving. */
export function reviewInvoiceDraftAmounts(values: InvoiceDraftValues) {
  const calculation = calculateEstimateTotals({
    items: values.items,
    ...values.totals,
    deposit: { type: "none" },
  });
  return {
    calculation,
    valid: (values.items.length === 0 || calculation.items.subtotalCents !== null)
      && Object.keys(calculation.errors).length === 0,
  };
}

export function invoicePricingMatches(left: InvoiceAgreedPricing, right: InvoiceAgreedPricing) {
  function decimal(value: string, scale: 2 | 3, digits: number) {
    return parseEstimateDecimal(value, scale, digits)?.toString() ?? value;
  }
  function pricing({ items, totals: { discount, taxRate } }: InvoiceAgreedPricing) {
    return JSON.stringify({
      items: items.map(item => [item.description, decimal(item.quantity, 3, 7), decimal(item.unitPrice, 2, 7),
        item.taxable, item.included, item.catalog?.unit ?? item.unit ?? ""]),
      discount: [discount.type, discount.type === "none" ? "" : decimal(discount.value, discount.type === "percent" ? 3 : 2, 8)],
      taxRate: decimal(taxRate, 3, 3),
    });
  }
  return pricing(left) === pricing(right);
}
