"use client";

import { useId } from "react";
import type { EstimateTotalsCalculation } from "@salesmora/domain";
import { MoneyText, TextField } from "@salesmora/ui";
import { DocumentTermsCard, type DocumentPaymentPreset } from "../../documents/document-terms-card/document-terms-card";
import type { EstimateStatus } from "../estimate-preview.types";
import { estimateInput } from "../estimate-ui";
import { estimateTotalsData } from "../estimate-totals/estimate-totals.data";
import { estimateTermsCardData as c } from "./estimate-terms-card.data";
import type { EstimateTermsErrors, EstimateTermsValues } from "./estimate-terms-card.validation";

export type EstimatePaymentPreset = DocumentPaymentPreset;
export type EstimateTermsCardProps = {
  value: EstimateTermsValues;
  timezone: string;
  /** Recomputed by the host from the same current items, totals and deposit used by EstimateTotals. */
  calculation: EstimateTotalsCalculation;
  paymentPresets?: readonly EstimatePaymentPreset[];
  status?: EstimateStatus;
  canEdit?: boolean;
  pending?: boolean;
  errors?: EstimateTermsErrors;
  onChange?: (value: EstimateTermsValues) => void;
};

export function EstimateTermsCard({
  value, calculation, paymentPresets = [], status = "draft", canEdit = false,
  pending = false, errors = {}, onChange,
}: EstimateTermsCardProps) {
  const id = useId();
  const editable = status === "draft" && canEdit && !!onChange;
  const depositError = calculation.errors.deposit ? estimateTotalsData.errors[calculation.errors.deposit] : undefined;
  function change(patch: Partial<EstimateTermsValues>) {
    if (editable && !pending) onChange?.({ ...value, ...patch });
  }

  return <DocumentTermsCard
    value={value}
    dates={[{ key: "validUntil", label: c.optional(c.validUntil), readOnlyLabel: c.validUntil, value: value.validUntil, error: errors.validUntil }]}
    copy={c} paymentPresets={paymentPresets} editable={editable} pending={pending} errors={errors}
    onTextChange={change} onDateChange={(_key, date) => change({ validUntil: date })}
    editableExtra={<>
      <div className="grid min-w-0 gap-2">
        <label htmlFor={`${id}-deposit-type`} className="text-sm font-semibold">{c.depositType}</label>
        <select id={`${id}-deposit-type`} value={value.deposit.type} disabled={pending} className={estimateInput}
          onChange={(event) => {
            const type = event.target.value;
            if (type === "none") change({ deposit: { type } });
            else if (type === "percent" || type === "amount") change({ deposit: { type, value: "" } });
          }}>
          <option value="none">{c.types.none}</option>
          <option value="percent">{c.types.percent}</option>
          <option value="amount">{c.types.amount}</option>
        </select>
      </div>
      {value.deposit.type !== "none" && <TextField
        name="deposit"
        label={value.deposit.type === "percent" ? c.depositPercent : c.depositAmount}
        required value={value.deposit.value} disabled={pending}
        error={!!depositError} helperText={depositError ?? c.depositValueHint}
        slotProps={{ input: { className: "has-focus-visible:focus-ring" }, htmlInput: { inputMode: "decimal" } }}
        onChange={(event) => {
          if (value.deposit.type !== "none") change({ deposit: { ...value.deposit, value: event.target.value } });
        }} />}
    </>}
    readOnlyExtra={<div>
      <dt className="text-sm font-semibold text-muted">{c.depositType}</dt>
      <dd className="m-0 mt-1 whitespace-pre-wrap text-sm leading-6 wrap-anywhere">
        {value.deposit.type === "none" ? c.noDeposit
          : value.deposit.type === "percent" ? c.percentSetting(value.deposit.value.trim() || c.notProvided)
            : c.amountSetting(value.deposit.value.trim() || c.notProvided)}
      </dd>
    </div>}
    footer={<>
      {!editable && depositError && <p role="alert" className="m-0 text-sm text-error">{depositError}</p>}
      <p className="m-0 text-sm leading-6 text-muted wrap-anywhere">{c.depositHint}</p>
      <div className="grid min-w-0 gap-3 border-t border-line pt-4">
        {([[c.deposit, calculation.depositCents], [c.balance, calculation.balanceCents]] as const).map(([label, cents]) => (
          <div key={label} role="group" aria-label={label}>
            <dl className="m-0 flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted">{label}</dt>
              <dd className="m-0 max-w-full font-semibold wrap-anywhere"><MoneyText cents={cents} /></dd>
            </dl>
          </div>
        ))}
      </div>
      {(calculation.depositCents === null || calculation.balanceCents === null) &&
        <p className="m-0 text-sm leading-6 text-muted">{c.unavailable}</p>}
    </>}
  />;
}
