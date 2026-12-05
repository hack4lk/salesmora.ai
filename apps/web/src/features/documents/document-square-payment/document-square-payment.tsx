"use client";

import { useId, type ReactNode } from "react";

type PaymentChoicesProps = {
  manualLabel: string;
  squareLabel?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  squareDisabled?: boolean;
  onChange: (selected: boolean) => void;
};

export function DocumentPaymentChoices({ manualLabel, selected, disabled, squareDisabled, onChange, squareLabel = "Pay with Square" }: PaymentChoicesProps) {
  const id = useId();
  return <fieldset aria-label="Payment method" disabled={disabled} className="m-0 grid min-w-0 gap-3 border-0 p-0">
    <label className="flex items-center gap-2 text-sm">
      <input type="radio" name={id} checked={!selected} onChange={() => onChange(false)} />
      {manualLabel}
    </label>
    <label className="flex flex-wrap items-center gap-2 text-sm">
      <input type="radio" name={id} checked={!!selected} disabled={squareDisabled} onChange={() => onChange(true)} />
      {squareLabel}
    </label>
  </fieldset>;
}
