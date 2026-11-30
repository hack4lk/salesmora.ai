"use client";

import { DocumentDetailsCard, type DocumentDetailsCardProps } from "../../documents/document-details-card/document-details-card";
import { invoiceDetailsCardData as c } from "./invoice-details-card.data";

export type InvoiceDetailsCardProps = Omit<DocumentDetailsCardProps, "copy" | "readOnlyDescription" | "editable" | "revision"> & {
  /** Presentation grant only; the host must authorize and enforce invoice editability. */
  canEdit?: boolean;
};

export function InvoiceDetailsCard({ canEdit = false, ...props }: InvoiceDetailsCardProps) {
  return <DocumentDetailsCard {...props} copy={c} readOnlyDescription={c.readOnly} editable={canEdit} />;
}
