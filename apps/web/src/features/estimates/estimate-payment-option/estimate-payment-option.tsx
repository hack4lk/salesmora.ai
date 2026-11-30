"use client";

import { DocumentPaymentOption, type DocumentPaymentOptionProps } from "../../documents/document-payment-option/document-payment-option";
import { estimatePaymentOptionData } from "./estimate-payment-option.data";

export type EstimatePaymentOptionProps = Omit<DocumentPaymentOptionProps, "copy" | "showCustomerCallout">;

export function EstimatePaymentOption(props: EstimatePaymentOptionProps) {
  return <DocumentPaymentOption {...props} copy={estimatePaymentOptionData} showCustomerCallout />;
}
