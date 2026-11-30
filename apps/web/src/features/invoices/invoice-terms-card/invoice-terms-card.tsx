"use client";

import { DocumentTermsCard, type DocumentTermsTextValues } from "../../documents/document-terms-card/document-terms-card";
import { invoiceTermsCardData as c } from "./invoice-terms-card.data";

export type InvoiceTermsValues = DocumentTermsTextValues & { issueDate: string; dueDate: string };
export type InvoiceTermsErrors = Partial<Record<keyof InvoiceTermsValues, string>>;
export type InvoiceTermsCardProps = {
  value: InvoiceTermsValues;
  canEdit?: boolean;
  pending?: boolean;
  errors?: InvoiceTermsErrors;
  onChange?: (value: InvoiceTermsValues) => void;
};

export function InvoiceTermsCard({
  value, canEdit = false, pending = false, errors = {}, onChange,
}: InvoiceTermsCardProps) {
  const editable = canEdit && !!onChange;
  function change(patch: Partial<InvoiceTermsValues>) {
    if (editable && !pending) onChange?.({ ...value, ...patch });
  }

  return <DocumentTermsCard
    value={value}
    dates={[
      { key: "issueDate", label: c.issueDate, value: value.issueDate, error: errors.issueDate },
      { key: "dueDate", label: c.dueDate, value: value.dueDate, error: errors.dueDate },
    ]}
    copy={c} editable={editable} pending={pending} errors={errors}
    onTextChange={change} onDateChange={(key, date) => change({ [key]: date })}
  />;
}
