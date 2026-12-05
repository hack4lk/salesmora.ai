"use client";

import { useId, type ReactNode } from "react";
import { FormFeedback } from "@salesmora/ui";
import { documentInput, documentPanel, documentPrimary } from "../document-ui";
import { reviewDocumentPaymentLink } from "./document-payment-option.validation";

export type DocumentPaymentOptionCopy = {
  title: string;
  field: string;
  hint: string;
  action: string;
  external: string;
  printedLink: string;
};

export type DocumentPaymentOptionProps = {
  value: string;
  canEdit?: boolean;
  pending?: boolean;
  showErrors?: boolean;
  onChange?: (value: string) => void;
  copy: DocumentPaymentOptionCopy;
  showCustomerCallout: boolean;
  methodChoice?: ReactNode;
  hideLinkField?: boolean;
  standardPanel?: boolean;
};

export function DocumentPaymentOption({
  value, canEdit = false, pending = false, showErrors = false, onChange,
  copy: c, showCustomerCallout, methodChoice, hideLinkField = false, standardPanel = false,
}: DocumentPaymentOptionProps) {
  const id = useId();
  const review = reviewDocumentPaymentLink(value);
  const editable = canEdit && !!onChange;
  if (!editable && (!showCustomerCallout || review.state === "empty")) return null;

  return <section aria-labelledby={`${id}-title`}
    className={`${documentPanel} grid min-w-0 gap-4 ${standardPanel ? "" : "border-primary/40 bg-primary/5"} break-inside-avoid print:bg-paper print:p-3`}>
    <h2 id={`${id}-title`} className={editable ? "m-0 text-lg font-semibold text-ink" : "sr-only"}>{c.title}</h2>
    {editable && methodChoice}
    {editable ? !hideLinkField && <div className="grid min-w-0 gap-2">
      <label htmlFor={`${id}-link`} className="text-sm font-semibold">{c.field}</label>
      <input id={`${id}-link`} name="paymentLink" type="url" value={value} disabled={pending}
        autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={2048} className={documentInput}
        aria-invalid={showErrors && review.state === "invalid"} aria-describedby={`${id}-hint`}
        onChange={event => { if (!pending) onChange?.(event.target.value); }} />
      <p id={`${id}-hint`} className={`m-0 text-sm leading-6 ${showErrors && review.state === "invalid" ? "text-red-800" : "text-muted"}`}>
        {showErrors && review.state === "invalid" ? review.error : c.hint}
      </p>
    </div>
      : review.state === "invalid" ? <FormFeedback kind="error" message={review.error} />
        : review.state === "ready" && <div className="flex min-w-0 items-center gap-4">
          <a href={review.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
            className={`${documentPrimary} shrink-0 print:hidden`}>{c.action}<span className="sr-only"> — {c.external}</span></a>
          <p className="m-0 min-w-0 flex-1 text-sm leading-6 wrap-anywhere">
            <span className="font-semibold">{c.printedLink}: </span>
            <a href={review.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
              className="text-primary-dark underline focus-visible:focus-ring">{review.href}</a>
          </p>
        </div>}
  </section>;
}
