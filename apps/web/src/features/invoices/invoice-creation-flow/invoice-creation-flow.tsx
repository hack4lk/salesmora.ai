"use client";

import { EstimateCreationFlow, type EstimateCreationFlowProps } from "../../estimates/estimate-creation-flow/estimate-creation-flow";
import { invoiceCreationFlowData } from "./invoice-creation-flow.data";

export type InvoiceCreationFlowProps = Omit<EstimateCreationFlowProps,
  "step" | "copy" | "showBackOnDetails" | "onSend" | "sendDisabled" | "onPublish" | "publishDisabled">;

/** Details-stage layout only; the host handles validation, unsaved edits and transitions. */
export function InvoiceCreationFlow(props: InvoiceCreationFlowProps) {
  return <EstimateCreationFlow {...props} step="details" copy={invoiceCreationFlowData} showBackOnDetails />;
}
