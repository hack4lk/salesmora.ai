"use client";

import { EstimateTotals, type EstimateTotalsProps } from "../../estimates/estimate-totals/estimate-totals";
import { invoiceTotalsData } from "./invoice-totals.data";

export type InvoiceTotalsProps = Omit<EstimateTotalsProps, "deposit" | "status" | "copy" | "showDeposit">;

export function InvoiceTotals(props: InvoiceTotalsProps) {
  return <EstimateTotals {...props} deposit={{ type: "none" }} copy={invoiceTotalsData} showDeposit={false} />;
}
