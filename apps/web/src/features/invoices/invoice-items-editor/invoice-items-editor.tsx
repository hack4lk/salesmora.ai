"use client";

import { EstimateItemsEditor, type EstimateItemsEditorProps } from "../../estimates/estimate-items-editor/estimate-items-editor";
import { invoiceItemsEditorData } from "./invoice-items-editor.data";

export type InvoiceItemsEditorProps = Omit<EstimateItemsEditorProps, "status" | "copy">;

export function InvoiceItemsEditor(props: InvoiceItemsEditorProps) {
  return <EstimateItemsEditor {...props} copy={invoiceItemsEditorData} />;
}
