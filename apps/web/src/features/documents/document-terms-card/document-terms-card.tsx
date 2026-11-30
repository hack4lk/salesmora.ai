"use client";

import { useId, type ReactNode } from "react";
import MuiTextField from "@mui/material/TextField";
import { fieldClasses } from "@salesmora/ui";
import { documentInput, documentPanel } from "../document-ui";

export type DocumentTermsTextValues = {
  message: string;
  paymentTerms: string;
  termsNote: string;
};
export type DocumentTermsCopy = {
  title: string;
  description: string;
  readOnly: string;
  notProvided: string;
  optional: (label: string) => string;
  fields: Record<keyof DocumentTermsTextValues, { label: string; limit: number; hint: string }>;
  count: (count: number, limit: number) => string;
  preset: string;
  choosePreset: string;
};
export type DocumentPaymentPreset = { id: string; label: string; text: string };
export type DocumentTermsDate<Key extends string> = {
  key: Key;
  label: string;
  readOnlyLabel?: string;
  value: string;
  error?: string;
};

export type DocumentTermsCardProps<Key extends string> = {
  value: DocumentTermsTextValues;
  dates: readonly DocumentTermsDate<Key>[];
  copy: DocumentTermsCopy;
  paymentPresets?: readonly DocumentPaymentPreset[];
  editable: boolean;
  pending: boolean;
  errors: Partial<Record<keyof DocumentTermsTextValues | Key, string>>;
  onTextChange: (patch: Partial<DocumentTermsTextValues>) => void;
  onDateChange: (key: Key, value: string) => void;
  editableExtra?: ReactNode;
  readOnlyExtra?: ReactNode;
  footer?: ReactNode;
};

export function DocumentTermsCard<Key extends string>({
  value, dates, copy: c, paymentPresets = [], editable, pending, errors,
  onTextChange, onDateChange, editableExtra, readOnlyExtra, footer,
}: DocumentTermsCardProps<Key>) {
  const id = useId();
  function textField(field: keyof DocumentTermsTextValues, rows: number) {
    const config = c.fields[field];
    return <MuiTextField key={field} label={c.optional(config.label)} name={field} value={value[field]}
      multiline rows={rows} fullWidth size="small" disabled={pending} className={fieldClasses}
      error={!!errors[field]} helperText={errors[field] ?? `${config.hint} ${c.count(value[field].length, config.limit)}`}
      slotProps={{ input: { className: "has-focus-visible:focus-ring" }, htmlInput: { maxLength: config.limit } }}
      onChange={(event) => onTextChange({ [field]: event.target.value })} />;
  }

  return <section aria-labelledby={`${id}-title`} aria-busy={pending} className={`${documentPanel} grid gap-5`}>
    <h2 id={`${id}-title`} className="m-0 text-lg font-semibold">{c.title}</h2>
    <p className="m-0 text-sm leading-6 text-muted">{editable ? c.description : c.readOnly}</p>
    {editable ? <fieldset disabled={pending} className="m-0 grid min-w-0 gap-5 border-0 p-0">
      <legend className="sr-only">{c.title}</legend>
      {textField("message", 4)}
      {dates.map(date => <div key={date.key} className="grid min-w-0 gap-2">
        <label htmlFor={`${id}-${date.key}`} className="text-sm font-semibold">{date.label}</label>
        <input id={`${id}-${date.key}`} name={date.key} type="date" value={date.value} disabled={pending}
          className={documentInput} aria-invalid={!!date.error}
          aria-describedby={date.error ? `${id}-${date.key}-hint` : undefined}
          onChange={(event) => onDateChange(date.key, event.target.value)} />
        {date.error && <p id={`${id}-${date.key}-hint`} className="m-0 text-sm leading-6 text-error wrap-anywhere">{date.error}</p>}
      </div>)}
      {paymentPresets.length > 0 && <div className="grid min-w-0 gap-2">
        <label htmlFor={`${id}-preset`} className="text-sm font-semibold">{c.preset}</label>
        <select id={`${id}-preset`} value="" disabled={pending} className={documentInput}
          onChange={(event) => {
            const preset = paymentPresets.find((entry) => entry.id === event.target.value);
            if (preset) onTextChange({ paymentTerms: preset.text });
          }}>
          <option value="" disabled>{c.choosePreset}</option>
          {paymentPresets.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
        </select>
      </div>}
      {textField("paymentTerms", 3)}
      {textField("termsNote", 3)}
      {editableExtra}
    </fieldset> : <dl className="m-0 grid min-w-0 gap-4">
      {([
        [c.fields.message.label, value.message],
        ...dates.map(date => [date.readOnlyLabel ?? date.label, date.value] as const),
        [c.fields.paymentTerms.label, value.paymentTerms],
        [c.fields.termsNote.label, value.termsNote],
      ] as const).map(([label, text]) => <div key={label}>
        <dt className="text-sm font-semibold text-muted">{label}</dt>
        <dd className="m-0 mt-1 whitespace-pre-wrap text-sm leading-6 wrap-anywhere">{text.trim() ? text : c.notProvided}</dd>
      </div>)}
      {readOnlyExtra}
    </dl>}
    {!editable && Object.entries(errors).map(([field, message]) => <p key={field} role="alert" className="m-0 text-sm text-error">{message}</p>)}
    {footer}
  </section>;
}
