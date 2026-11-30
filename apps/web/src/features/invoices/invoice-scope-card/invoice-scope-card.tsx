"use client";

import { DocumentScopeCard, type DocumentScopeCardProps } from "../../documents/document-scope-card/document-scope-card";
import { invoiceScopeCardData } from "./invoice-scope-card.data";

export type InvoiceScopeCardProps = Omit<DocumentScopeCardProps, "copy">;

export function InvoiceScopeCard(props: InvoiceScopeCardProps) {
  return <DocumentScopeCard {...props} copy={invoiceScopeCardData} />;
}
