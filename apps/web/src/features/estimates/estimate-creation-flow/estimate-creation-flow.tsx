"use client";

import { useEffect, useId, useRef, type FormEvent, type ReactNode } from "react";
import { FormFeedback, ProgressSteps } from "@salesmora/ui";
import { estimateButton, estimatePrimary } from "../estimate-ui";
import {
  estimateCreationFlowData, estimateCreationStepOrder, type EstimateCreationStep,
} from "./estimate-creation-flow.data";

export type CreationFlowCopy = {
  progress: string;
  current?: (step: number) => string;
  steps: Record<EstimateCreationStep, { label: string; title: string; description: string }>;
  back: Record<"review" | "send", string>;
  backSelection: string;
  continue: Record<"details" | "review", string>;
  save: string;
  send: string;
  publish: string;
  pending: string;
};
export type EstimateCreationFlowProps = {
  step: EstimateCreationStep;
  children: ReactNode;
  pending?: boolean;
  continueDisabled?: boolean;
  sendDisabled?: boolean;
  publishDisabled?: boolean;
  error?: string;
  notice?: string;
  onBack: () => void;
  onContinue?: () => void;
  onSaveDraft?: () => void;
  onSend?: () => void;
  onPublish?: () => void;
  copy?: CreationFlowCopy;
  showBackOnDetails?: boolean;
};

/** The host preserves edits, validates each transition and confirms authoritative save/delivery results. */
export function EstimateCreationFlow({
  step, children, pending = false, continueDisabled = false, sendDisabled = false, publishDisabled = false,
  error, notice, onBack, onContinue, onSaveDraft, onSend, onPublish, copy = estimateCreationFlowData,
  showBackOnDetails = false,
}: EstimateCreationFlowProps) {
  const c = copy;
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const previous = useRef(step);
  const index = estimateCreationStepOrder.indexOf(step);
  useEffect(() => {
    if (previous.current !== step) heading.current?.focus();
    previous.current = step;
  }, [step]);
  useEffect(() => {
    if (error) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [error]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (step === "send") {
      if (!sendDisabled) onSend?.();
    } else if (!continueDisabled) onContinue?.();
  }

  return <div className="grid min-w-0 gap-6">
    <div className="print:hidden">
      <ProgressSteps steps={estimateCreationStepOrder.map(key => ({ id: key, label: c.steps[key].label }))}
        currentStep={step} ariaLabel={c.progress} />
    </div>
    <section aria-labelledby={`${id}-title`} className="grid min-w-0 gap-6">
      <header className="grid gap-2 print:hidden">
        {c.current && <p className="m-0 text-sm font-semibold text-primary-dark">{c.current(index + 1)}</p>}
        <h2 id={`${id}-title`} ref={heading} tabIndex={-1}
          className="m-0 text-heading font-semibold text-ink focus-visible:focus-ring">{c.steps[step].title}</h2>
        <p id={`${id}-description`} className="m-0 max-w-3xl text-base leading-6 text-muted">{c.steps[step].description}</p>
      </header>
      <form ref={form} noValidate aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
        aria-busy={pending} onSubmit={submit} className="grid min-w-0 gap-6">
        <fieldset disabled={pending} className="m-0 grid min-w-0 gap-6 border-0 p-0">{children}</fieldset>
        <div className="grid gap-3 print:hidden">
          {error && <FormFeedback kind="error" message={error} />}
          {notice && <p role="status" className="m-0 text-sm leading-6">{notice}</p>}
          <div className="flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
            <div>{(step !== "details" || showBackOnDetails) && <button type="button" className={`${estimateButton} w-full sm:w-auto`}
              disabled={pending} onClick={onBack}>{step === "details" ? c.backSelection : c.back[step]}</button>}</div>
            <div className="flex flex-col gap-3 sm:flex-row">
              {onSaveDraft && <button type="button" className={estimateButton} disabled={pending}
                onClick={onSaveDraft}>{c.save}</button>}
              {step === "send" ? <>
                {onPublish && <button type="button" className={estimateButton}
                  disabled={pending || publishDisabled} onClick={onPublish}>{c.publish}</button>}
                {onSend && <button type="submit" className={estimatePrimary}
                  disabled={pending || sendDisabled}>{pending ? c.pending : c.send}</button>}
              </> : onContinue && <button type="submit" className={estimatePrimary}
                disabled={pending || continueDisabled}>{pending ? c.pending : c.continue[step]}</button>}
            </div>
          </div>
        </div>
      </form>
    </section>
  </div>;
}
