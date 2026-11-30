"use client";

import {
  InvoicePaymentRecording,
  type InvoicePaymentRecordingProps,
} from "../invoice-payment-recording/invoice-payment-recording";

export type InvoicePaymentRecordingPageProps = InvoicePaymentRecordingProps;

export function InvoicePaymentRecordingPage(
  props: InvoicePaymentRecordingPageProps,
) {
  return (
    <div className="min-w-0">
      <InvoicePaymentRecording {...props} />
    </div>
  );
}
