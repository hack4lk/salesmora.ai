"use client";

import { EstimateLinkedRecord, type EstimateLinkedRecordProps } from "../../estimates/estimate-linked-record/estimate-linked-record";
import { invoiceLinkedRecordData as c } from "./invoice-linked-record.data";

export type InvoiceLinkedRecordProps = Pick<EstimateLinkedRecordProps, "record" | "state" | "disabled" | "onRetry"> & {
  /** The host must authorize the source and verify the accepted revision. */
  sourceEstimate?: { number: string; revision: number };
};

export function InvoiceLinkedRecord({ sourceEstimate, ...props }: InvoiceLinkedRecordProps) {
  return <EstimateLinkedRecord {...props} description={c.description}
    recordContext={sourceEstimate && <p className="m-0 rounded-xl border border-line bg-canvas p-4 text-sm leading-6 wrap-anywhere">
      {c.source(sourceEstimate.number, sourceEstimate.revision)}
    </p>} />;
}
