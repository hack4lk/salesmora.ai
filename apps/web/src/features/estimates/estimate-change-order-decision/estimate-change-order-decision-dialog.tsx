"use client";

import { useId } from "react";
import MuiTextField from "@mui/material/TextField";
import { ConfirmDialog, fieldClasses, MoneyText } from "@salesmora/ui";
import { isEstimateDecisionChannel, isEstimateDecisionOutcome } from "../estimate-decision-dialog/estimate-decision-dialog.preview";
import { EstimateChangeOrderAmount } from "../estimate-change-orders/estimate-change-orders";
import { estimateDecisionChannels, estimateDecisionOutcomes } from "../estimate-preview.types";
import { isEstimateLocalDate } from "../estimate-timestamp";
import { estimateInput } from "../estimate-ui";
import {
  changeOrderDecisionData as c,
  type ChangeOrderDecisionCommand,
  type ChangeOrderDecisionInput,
  type ChangeOrderDecisionReview,
} from "./estimate-change-order-decision.data";

export type EstimateChangeOrderDecisionDialogProps = {
  open: boolean;
  review: ChangeOrderDecisionReview | { state: "stale" | "forbidden" };
  value: ChangeOrderDecisionInput;
  pending?: boolean;
  error?: string;
  onChange: (value: ChangeOrderDecisionInput) => void;
  onConfirm: (command: ChangeOrderDecisionCommand) => void | Promise<void>;
  onClose: () => void;
};

export function EstimateChangeOrderDecisionDialog({
  open, review, value, pending = false, error, onChange, onConfirm, onClose,
}: EstimateChangeOrderDecisionDialogProps) {
  const id = useId();
  if (review.state !== "ready") return (
    <ConfirmDialog open={open} title={c.title} description={review.state === "stale" ? c.stale : c.denied}
      confirmLabel={c.confirm} confirmDisabled onConfirm={() => {}} onClose={onClose} printHidden />
  );

  const { order } = review;
  const correction = review.mode === "correct";
  const outcome = correction ? review.previous.outcome : value.outcome;
  const accepted = outcome === "accepted";
  const dateError = !isEstimateLocalDate(value.decisionDate) || !isEstimateLocalDate(review.today)
    ? c.errors.date : value.decisionDate > review.today ? c.errors.future : undefined;
  const noteError = value.note.length > c.limit ? c.errors.note : undefined;
  const reason = value.reason.trim();
  const reasonError = correction && (!reason || value.reason.length > c.limit);
  const channel = value.channel;
  const appliedDelta = accepted ? order.proposedDeltaCents : 0;
  const agreedAfter = correction ? review.currentAgreedCents : accepted ? order.proposedTotalCents : order.agreedBeforeCents;
  const commandBase = {
    orderId: order.id, expectedVersion: order.version, decisionDate: value.decisionDate, note: value.note.trim(),
  };
  const command: ChangeOrderDecisionCommand | null = !isEstimateDecisionChannel(channel) || dateError || noteError || reasonError
    ? null : correction
      ? { ...commandBase, channel, mode: "correct", previousDecisionId: review.previous.id, reason }
      : { ...commandBase, channel, mode: "record", outcome };

  function change(patch: Partial<ChangeOrderDecisionInput>) {
    if (!pending) onChange({ ...value, ...patch });
  }

  return <ConfirmDialog open={open} title={correction ? c.correctionTitle : c.title}
    description={correction ? c.correctionDescription : c.description}
    confirmLabel={correction ? c.confirmCorrection : c.confirm} pendingLabel={c.pending} pending={pending}
    error={error} confirmDisabled={!command} onClose={onClose} printHidden
    onConfirm={() => { if (command && !pending) return onConfirm(command); }}>
    <div className="grid min-w-0 gap-4">
      <div className="grid min-w-0 gap-1 rounded-xl bg-canvas p-3 text-sm wrap-anywhere">
        <strong>{order.title}</strong>
        <p className="m-0 text-muted">{order.number} · {order.estimateNumber} · {order.recipient}</p>
      </div>

      <fieldset disabled={pending} className="m-0 grid min-w-0 gap-4 border-0 p-0">
        <legend className="sr-only">{correction ? c.correctionTitle : c.title}</legend>
        {correction ? <p className="m-0 text-sm"><strong>{c.outcome}</strong> · {c.outcomes[outcome]}</p>
          : <div className="grid min-w-0 gap-1">
            <label htmlFor={`${id}-outcome`} className="text-sm font-semibold">{c.outcome}</label>
            <select id={`${id}-outcome`} className={estimateInput} value={outcome}
              onChange={event => { if (isEstimateDecisionOutcome(event.target.value)) change({ outcome: event.target.value }); }}>
              {estimateDecisionOutcomes.map(option => <option key={option} value={option}>{c.outcomes[option]}</option>)}
            </select>
          </div>}

        <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
          <div className="grid min-w-0 gap-1">
            <label htmlFor={`${id}-date`} className="text-sm font-semibold">{c.date}</label>
            <input id={`${id}-date`} type="date" className={estimateInput} value={value.decisionDate} required
              max={review.today} aria-invalid={!!dateError} aria-describedby={`${id}-date-hint`}
              onChange={event => change({ decisionDate: event.target.value })} />
            <p id={`${id}-date-hint`} className={`m-0 text-sm ${dateError ? "text-error" : "text-muted"}`}>
              {dateError ?? c.dateHint(review.timezone)}
            </p>
          </div>
          <div className="grid min-w-0 gap-1">
            <label htmlFor={`${id}-channel`} className="text-sm font-semibold">{c.channel}</label>
            <select id={`${id}-channel`} className={estimateInput} value={value.channel} required
              onChange={event => {
                const next = event.target.value;
                if (next === "" || isEstimateDecisionChannel(next)) change({ channel: next });
              }}>
              <option value="">{c.chooseChannel}</option>
              {estimateDecisionChannels.map(option => <option key={option} value={option}>{c.channels[option]}</option>)}
            </select>
          </div>
        </div>
        <MuiTextField label={c.note} value={value.note} multiline minRows={2} size="small" className={fieldClasses}
          error={!!noteError} helperText={noteError ?? c.noteHint} slotProps={{ htmlInput: { maxLength: c.limit } }}
          onChange={event => change({ note: event.target.value })} />
        {correction && <MuiTextField label={c.reason} value={value.reason} required multiline minRows={2} size="small" className={fieldClasses}
          helperText={c.reasonHint} slotProps={{ htmlInput: { maxLength: c.limit } }}
          onChange={event => change({ reason: event.target.value })} />}
      </fieldset>

      <dl className="m-0 grid gap-2 rounded-xl bg-canvas p-3 text-sm">
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
          <dt className="text-muted">{c.agreedBefore}</dt><dd className="m-0"><MoneyText cents={order.agreedBeforeCents} /></dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
          <dt className="text-muted">{correction ? c.alreadyApplied : c.applied}</dt>
          <dd className="m-0"><EstimateChangeOrderAmount cents={appliedDelta} /></dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-line pt-2 font-semibold">
          <dt>{correction ? c.agreement : c.agreedAfter}</dt><dd className="m-0"><MoneyText cents={agreedAfter} /></dd>
        </div>
      </dl>
      <p className="m-0 text-sm text-muted">{correction ? c.correctedEffect : accepted ? c.acceptedEffect : c.declinedEffect}</p>
    </div>
  </ConfirmDialog>;
}
