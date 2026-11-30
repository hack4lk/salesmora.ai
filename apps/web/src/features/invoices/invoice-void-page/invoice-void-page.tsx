"use client";

import {
  InvoiceVoidReview,
  type InvoiceVoidReviewProps,
} from "../invoice-void-review/invoice-void-review";

export function InvoiceVoidPage(props: InvoiceVoidReviewProps) {
  return (
    <div className="mx-auto grid max-w-3xl min-w-0 gap-6">
      {props.status !== "loading" && props.status !== "unavailable" && (
        <h1 className="m-0 text-2xl font-semibold wrap-anywhere">
          Invoice {props.invoiceNumber}
        </h1>
      )}
      <InvoiceVoidReview {...props} />
    </div>
  );
}
