"use client";

import { useId } from "react";
import { StatusBadge, TextField } from "@salesmora/ui";
import { estimateButton, estimateInput, estimatePanel } from "../estimate-ui";
import {
  changeOrderSharingData as c,
  type ChangeOrderDeliveryValues,
  type ChangeOrderSharedResult,
} from "./estimate-change-order-sharing.data";

export type EstimateChangeOrderDeliveryProps =
  | {
    state: "draft";
    value: ChangeOrderDeliveryValues;
    errors?: Partial<Record<keyof ChangeOrderDeliveryValues, string>>;
    disabled?: boolean;
    onChange?: (value: ChangeOrderDeliveryValues) => void;
  }
  | {
    state: "shared";
    result: ChangeOrderSharedResult;
    copyState?: "idle" | "copying" | "copied" | "failed";
    onShowLink?: () => void;
    loadingLink?: boolean;
    onCopyLink?: () => void;
    showAwaiting?: boolean;
    linkAvailable?: boolean;
  };

export function EstimateChangeOrderDelivery(props: EstimateChangeOrderDeliveryProps) {
  const id = useId();
  const shell = `${estimatePanel} grid gap-4 print:hidden`;
  if (props.state === "draft") {
    const { value, errors, disabled = !props.onChange, onChange } = props;
    return <section aria-labelledby={`${id}-title`} className={shell}>
      <h2 id={`${id}-title`} className="m-0 text-lg font-semibold">{c.delivery}</h2>
      <TextField label={c.email} type="email" required value={value.email} disabled={disabled || !onChange}
        error={!!errors?.email} helperText={errors?.email ?? c.emailHelp} slotProps={{ htmlInput: { maxLength: 254 } }}
        onChange={event => onChange?.({ ...value, email: event.target.value })} />
      <TextField label={c.subject} required value={value.subject} disabled={disabled || !onChange}
        error={!!errors?.subject} helperText={errors?.subject} slotProps={{ htmlInput: { maxLength: 300 } }}
        onChange={event => onChange?.({ ...value, subject: event.target.value })} />
      <p className="m-0 rounded-xl bg-canvas p-3 text-sm text-muted">{c.shareHint}</p>
    </section>;
  }

  const { result, copyState = "idle", onCopyLink, onShowLink, loadingLink, showAwaiting = true, linkAvailable = true } = props;
  return <section aria-labelledby={`${id}-title`} className={shell} aria-busy={copyState === "copying"}>
    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="grid min-w-0 gap-2">
        <h2 id={`${id}-title`} className="m-0 text-lg font-semibold">{c.deliveryResult}</h2>
        <div className="flex flex-wrap gap-2">
          {showAwaiting && <StatusBadge label={c.awaiting} tone="warning" dot />}
          <StatusBadge {...c.emailStatuses[result.email]} dot />
        </div>
        <p className="m-0 text-sm text-muted" aria-live="polite">{
          linkAvailable || result.email !== "not-sent" ? c.deliveryMessages[result.email] : "The customer link is unavailable."
        }</p>
      </div>
      <div className="flex flex-wrap gap-2 sm:justify-end">
        {result.customerLink && <a href={result.customerLink} target="_blank" rel="noopener noreferrer" className={`${estimateButton} inline-flex items-center`}>{c.open}</a>}
        {!result.customerLink && onShowLink && <button type="button" className={estimateButton} disabled={loadingLink} onClick={onShowLink}>Show customer link</button>}
        {result.customerLink && onCopyLink && <button type="button" className={estimateButton} disabled={copyState === "copying"} onClick={onCopyLink}>
          {copyState === "copying" ? c.copying : c.copy}
        </button>}
      </div>
    </div>
    {copyState === "copied" && <p role="status" className="m-0 text-sm">{c.copied}</p>}
    {copyState === "failed" && <div className="grid min-w-0 gap-2">
      <p role="status" className="m-0 text-sm text-muted">{c.copyFailed}</p>
      <label htmlFor={`${id}-link`} className="text-sm font-semibold">{c.customerLink}</label>
      <input id={`${id}-link`} className={estimateInput} value={result.customerLink} readOnly onFocus={event => event.target.select()} />
    </div>}
  </section>;
}
