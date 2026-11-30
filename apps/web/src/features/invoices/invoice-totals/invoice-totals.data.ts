import type { TotalsCopyOverrides } from "../../estimates/estimate-totals/estimate-totals";

export const invoiceTotalsData = {
  title: "Invoice totals",
  locked: "You can view these totals, but you cannot edit them.",
  tooManyItems: "Remove extra line items. Invoices can contain at most 100 lines.",
} satisfies TotalsCopyOverrides;

export const invoiceTotalsStoryData = {
  notice: "Component preview with fictional line items and totals. Nothing is saved or sent.",
  items: [
    { description: "Cabinet materials", quantity: "1", unitPrice: "600.00", taxable: true, included: false },
    { description: "Cabinet installation", quantity: "1", unitPrice: "400.00", taxable: false, included: false },
  ],
  smallItems: [
    { description: "Taxable part", quantity: "1", unitPrice: "0.01", taxable: true, included: false },
    { description: "Non-taxable work", quantity: "1", unitPrice: "0.01", taxable: false, included: false },
  ],
} as const;
