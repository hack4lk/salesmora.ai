"use client";

import { useId } from "react";
import { leadSchema } from "@salesmora/contracts";
import { FormFeedback, StatusBadge, TextField } from "@salesmora/ui";
import { documentPanel, documentPrimary } from "../../documents/document-ui";
import { estimateButton } from "../../estimates/estimate-ui";
import { invoiceDeliveryReviewData as c } from "./invoice-delivery-review.data";

type DeliveryStatus = keyof typeof c.delivery;
export type InvoiceDeliveryReviewState =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "error"; message: string }
  | { kind: "draft" }
  | { kind: "issued"; delivery: DeliveryStatus };

export type InvoiceDeliveryReviewProps = {
  state: InvoiceDeliveryReviewState;
  email: string;
  emailReadOnly?: boolean;
  canIssue: boolean;
  canSend: boolean;
  /** The host must authorize and verify the current reviewed invoice before either action. */
  reviewReady: boolean;
  reviewHint?: string;
  deliveryAvailable?: boolean;
  canCreateLink?: boolean;
  publicLink?: string | null;
  linkMessage?: string;
  pending?: boolean;
  error?: string;
  onEmailChange?: (email: string) => void;
  onSaveWithoutEmail?: () => void;
  onSend?: (email: string) => void;
  onCreateLink?: () => void;
  onCopyLink?: (link: string) => void | Promise<void>;
  onRetry?: () => void;
};

/** Presents delivery choices; the host owns authorization, validation and durable outcomes. */
export function InvoiceDeliveryReview({
  state, email, emailReadOnly = false, canIssue, canSend, reviewReady, reviewHint, deliveryAvailable = true,
  canCreateLink = false, publicLink = null, linkMessage, pending = false, error,
  onEmailChange, onSaveWithoutEmail, onSend, onCreateLink, onCopyLink, onRetry,
}: InvoiceDeliveryReviewProps) {
  const id = useId();
  const shell = `${documentPanel} grid min-w-0 gap-4`;
  const heading = <h2 id={id} className="m-0 text-lg font-semibold">{c.title}</h2>;
  if (state.kind === "loading") return <section aria-labelledby={id} aria-busy className={shell}>
    {heading}<p role="status" className="m-0 text-sm text-muted">{c.loading}</p>
  </section>;
  if (state.kind === "unavailable") return <section aria-labelledby={id} className={shell}>
    {heading}<FormFeedback kind="error" message={c.unavailable} />
  </section>;
  if (state.kind === "error") return <section aria-labelledby={id} className={shell}>
    {heading}<FormFeedback kind="error" message={state.message} />
    {onRetry && <button type="button" className={`${estimateButton} justify-self-start`} disabled={pending} onClick={onRetry}>{c.retry}</button>}
  </section>;

  const delivery = state.kind === "draft" ? c.delivery["not-sent"] : c.delivery[state.delivery];
  const sendAllowed = deliveryAvailable && canSend && (state.kind === "issued" || canIssue)
    && (state.kind === "draft" || state.delivery !== "queued");
  const sendLabel = state.kind === "issued" && state.delivery === "sent" ? c.resend
    : state.kind === "issued" && state.delivery === "failed" ? c.retryDelivery : c.send;
  const actionEffects = !deliveryAvailable ? c.issueOnlyEffects
    : state.kind === "draft" ? c.draftEffects
      : state.delivery === "sent" ? c.resendEffects
        : state.delivery === "failed" ? c.retryEffects : c.issuedEffects;
  const saveAllowed = state.kind === "draft" && canIssue;
  const emailResult = leadSchema.shape.email.safeParse(email);
  const validEmail = emailResult.success && !!emailResult.data;
  const canEditEmail = sendAllowed && !!onEmailChange && !pending && !emailReadOnly;
  const canRequestSend = sendAllowed && !!onSend && (!!onEmailChange || emailReadOnly) && validEmail && reviewReady && !pending;
  const canRequestSave = saveAllowed && !!onSaveWithoutEmail && reviewReady && !pending;
  const canRequestLink = canCreateLink && state.kind === "issued" && !publicLink && !!onCreateLink && !pending;
  const canCopyLink = canCreateLink && state.kind === "issued" && !!publicLink && !!onCopyLink && !pending;
  const actionUnavailable = (sendAllowed && (!onSend || (!onEmailChange && !emailReadOnly)))
    || (saveAllowed && !onSaveWithoutEmail)
    || (canCreateLink && state.kind === "issued" && (publicLink ? !onCopyLink : !onCreateLink));

  return <section aria-labelledby={id} aria-busy={pending} className={shell}>
    {heading}
    <p className="m-0 text-sm leading-6 text-muted">{state.kind === "draft"
      ? deliveryAvailable ? c.description : c.sendingUnavailable
      : deliveryAvailable ? c.issuedDescription : c.issuedSendingUnavailable}</p>
    <div className="flex flex-wrap items-center gap-3"><strong className="text-sm">{c.statusLabel}</strong>
      <StatusBadge label={delivery.label} tone={delivery.tone} /></div>
    <p className="m-0 text-sm leading-6 text-muted">{delivery.description}</p>
    {sendAllowed && <TextField name="deliveryEmail" type="email" label={c.email} required value={email}
      disabled={!canEditEmail && !emailReadOnly || pending} error={!validEmail} helperText={validEmail ? c.emailHint : c.invalidEmail}
      onChange={event => { if (canEditEmail) onEmailChange?.(event.target.value); }}
      slotProps={{ input: { className: "has-focus-visible:focus-ring" }, htmlInput: { maxLength: 254, readOnly: emailReadOnly } }} />}
    {!reviewReady && (sendAllowed || saveAllowed) && (reviewHint
      ? <p role="status" className="m-0 text-sm leading-6 text-muted">{reviewHint}</p>
      : <FormFeedback kind="error" message={c.reviewUnavailable} />)}
    {actionUnavailable && <FormFeedback kind="error" message={c.actionUnavailable} />}
    {error && <FormFeedback kind="error" message={error} />}
    {pending && <p role="status" className="m-0 text-sm text-muted">{c.pending}</p>}
    {(sendAllowed || saveAllowed) && <div className="grid gap-3">
      {sendAllowed && <button type="button" className={documentPrimary} disabled={!canRequestSend}
        onClick={() => { if (canRequestSend) onSend?.(email.trim()); }}>{sendLabel}</button>}
      {saveAllowed && <button type="button" className={estimateButton} disabled={!canRequestSave}
        onClick={() => { if (canRequestSave) onSaveWithoutEmail?.(); }}>{c.save}</button>}
    </div>}
    {(sendAllowed || saveAllowed) && <p className="m-0 text-sm leading-6 text-muted">{actionEffects}</p>}
    {!sendAllowed && !saveAllowed && state.kind === "draft" && <p className="m-0 text-sm text-muted">{c.noActions}</p>}
    {state.kind === "issued" && canCreateLink && <section className={`${documentPanel} grid gap-3`}
      aria-label={c.customerLinkLabel}>
      <h3 className="m-0 text-base font-semibold">{c.customerLinkLabel}</h3>
      <p className="m-0 text-sm leading-6 text-muted">{c.customerLinkHint}</p>
      {publicLink ? <>
        <label htmlFor={`${id}-customer-link`} className="grid gap-2 text-sm font-medium">
          {c.customerLinkLabel}
          <input id={`${id}-customer-link`} name="customerInvoiceLink" type="text" value={publicLink}
            readOnly disabled={pending}
            className="min-h-11 min-w-0 rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink focus-visible:focus-ring"
            onFocus={event => event.currentTarget.select()} />
        </label>
        <div className="flex flex-wrap gap-3">
          <button type="button" className={documentPrimary} disabled={!canCopyLink}
            onClick={() => { if (canCopyLink) void onCopyLink?.(publicLink); }}>{c.copyLink}</button>
          <a className={`${estimateButton} inline-flex items-center`} href={publicLink}
            target="_blank" rel="noreferrer">{c.openLink}</a>
        </div>
      </> : <button type="button" className={documentPrimary} disabled={!canRequestLink}
        onClick={() => { if (canRequestLink) onCreateLink?.(); }}>
        {pending ? c.creatingLink : c.createLink}
      </button>}
      {linkMessage && <p role={linkMessage === c.copyFailed ? "alert" : "status"}
        className="m-0 text-sm text-muted">{linkMessage}</p>}
    </section>}
  </section>;
}
