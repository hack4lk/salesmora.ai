"use client";

import { DocumentPaymentOption, type DocumentPaymentOptionProps } from "../../documents/document-payment-option/document-payment-option";
import { invoicePaymentOptionData } from "./invoice-payment-option.data";

export type InvoicePaymentOptionProps = Omit<DocumentPaymentOptionProps, "copy" | "showCustomerCallout"> & {
  showReadOnlyLink?: boolean;
};

export function InvoicePaymentOption({ showReadOnlyLink = false, ...props }: InvoicePaymentOptionProps) {
  return <DocumentPaymentOption {...props} copy={invoicePaymentOptionData} showCustomerCallout={showReadOnlyLink} />;
}
