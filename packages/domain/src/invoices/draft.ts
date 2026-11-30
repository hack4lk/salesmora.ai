import type { InvoiceDraftValues } from "@salesmora/contracts";
import { calculateEstimateTotals } from "../estimates/totals";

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
