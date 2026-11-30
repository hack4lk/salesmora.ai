"use client";

import {
  EstimateInternalNotesCard,
  type EstimateInternalNotesCardProps,
} from "../../estimates/estimate-internal-notes-card/estimate-internal-notes-card";
import { invoiceInternalNotesCardData } from "./invoice-internal-notes-card.data";

export type InvoiceInternalNotesCardProps = Omit<EstimateInternalNotesCardProps, "status" | "readOnlyDescription">;

export function InvoiceInternalNotesCard(props: InvoiceInternalNotesCardProps) {
  return <EstimateInternalNotesCard {...props} readOnlyDescription={invoiceInternalNotesCardData.readOnly} />;
}
