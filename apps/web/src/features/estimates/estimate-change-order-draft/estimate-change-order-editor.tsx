"use client";

import { useEffect, useRef, useState } from "react";
import {
  estimateChangeOrderDraftReceiptSchema, estimateEmailDestinationSchema, type EstimateChangeOrderDraft, type EstimateChangeOrderEditorRead,
  type EstimateChangeOrderEditorSource,
} from "@salesmora/contracts";
import { EstimateCreationFlow } from "../estimate-creation-flow/estimate-creation-flow";
import { FormFeedback } from "@salesmora/ui";
import { EstimateChangeOrderDelivery } from "../estimate-change-order-sharing/estimate-change-order-delivery";
import { changeOrderSharingData, type ChangeOrderDeliveryValues, type ChangeOrderSharedResult } from "../estimate-change-order-sharing/estimate-change-order-sharing.data";
import { EstimateChangeOrderPaper } from "../estimate-change-order-sharing/estimate-change-order-paper";
import { EstimateChangeOrderDecisionDetails, type ChangeOrderDecisionActions } from "../estimate-change-order-decision/estimate-change-order-decision-details";
import { estimateButton } from "../estimate-ui";
import type { EstimateItemsCatalog } from "../estimate-items-editor/estimate-items-editor";
import { EstimateChangeOrderDraft as DraftForm } from "./estimate-change-order-draft";
import { changeOrderCreationFlowCopy, changeOrderDraftData as c } from "./estimate-change-order-draft.data";
import {
  changeOrderDraftPayload, changeOrderDraftReview, changeOrderEditorPresentation, changeOrderEditorValues,
  changeOrderPaperDocument, emptyChangeOrderDraft, estimateChangeOrderPath,
} from "./change-order-editor-data";

type DraftReceipt = ReturnType<typeof estimateChangeOrderDraftReceiptSchema.parse>;
export type ChangeOrderEditorSeed = EstimateChangeOrderEditorRead | { state: "new"; editor: EstimateChangeOrderEditorSource };
export type ChangeOrderSave = (draft: EstimateChangeOrderDraft, submissionId: string, binding?: {
  orderId: string; expectedVersion: number;
}) => Promise<DraftReceipt>;
type ShareDelivery = { mode: "publish" } | { mode: "send"; recipientEmail: string; subject: string };
export type ChangeOrderShare = (
  orderId: string, version: number, reviewHash: string, submissionId: string, delivery: ShareDelivery,
) => Promise<{ orderId: string }>;

type Props = {
  workspaceId: string;
  estimateId: string;
  seed: ChangeOrderEditorSeed;
  initialReview?: boolean;
  pendingNavigation?: boolean;
  catalog?: EstimateItemsCatalog;
  onSave: ChangeOrderSave;
  onShare?: ChangeOrderShare;
  readLink?: (orderId: string) => Promise<string>;
  decisionActions?: ChangeOrderDecisionActions;
  onNavigate: (href: string, replace?: boolean) => void;
  onReload: () => void;
};

export function EstimateChangeOrderEditor(props: Props) {
  const { seed, workspaceId, estimateId, onNavigate } = props;
  const back = estimateChangeOrderPath(workspaceId, estimateId);
  if (seed.state === "shared") return <div className="grid min-w-0 gap-5">
    <button type="button" className={`${estimateButton} justify-self-start`} onClick={() => onNavigate(back)}>
      {changeOrderCreationFlowCopy.backSelection}
    </button>
    <PublishedLink orderId={seed.id} email={seed.delivery} readLink={seed.linkAvailable ? props.readLink : undefined} />
    <EstimateChangeOrderDecisionDetails review={seed.decisionReview} actions={props.decisionActions}>
      <EstimateChangeOrderPaper document={changeOrderPaperDocument(seed.document)} />
    </EstimateChangeOrderDecisionDetails>
  </div>;
  return <DraftEditor {...props} seed={seed} />;
}

function PublishedLink({ orderId, email, readLink }: {
  orderId: string; email: ChangeOrderSharedResult["email"]; readLink?: Props["readLink"];
}) {
  const [link, setLink] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  async function load() {
    if (!readLink) return;
    setLoading(true);
    setError("");
    try { setLink(new URL(await readLink(orderId), window.location.origin).href); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "The customer link could not be loaded."); }
    finally { setLoading(false); }
  }
  async function copy() {
    setCopyState("copying");
    try { await navigator.clipboard.writeText(link); setCopyState("copied"); }
    catch { setCopyState("failed"); }
  }
  return <div className="grid gap-3">
    <EstimateChangeOrderDelivery state="shared" result={{ customerLink: readLink ? link || undefined : undefined, email }} showAwaiting={false}
      copyState={copyState} onCopyLink={() => { void copy(); }} loadingLink={loading}
      onShowLink={readLink ? () => { void load(); } : undefined} linkAvailable={!!readLink} />
    {error && <FormFeedback kind="error" message={error} />}
  </div>;
}

function DraftEditor({
  workspaceId, estimateId, seed, initialReview = false, pendingNavigation = false, catalog, onSave, onShare, onNavigate, onReload,
}: Props & { seed: Exclude<ChangeOrderEditorSeed, { state: "shared" }> }) {
  const [value, setValue] = useState(() => seed.state === "new" ? emptyChangeOrderDraft : changeOrderEditorValues(seed.draft));
  const [version, setVersion] = useState(seed.state === "draft" ? seed.version : 0);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(initialReview && seed.state === "draft" ? seed.sharingIssue ?? "" : "");
  const [conflict, setConflict] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [email, setEmail] = useState<ChangeOrderDeliveryValues>(() => seed.state === "draft" ? {
    email: seed.recipientEmail, subject: `Change order ${seed.number} from ${seed.document?.business.name ?? "your service provider"}`,
  } : { email: "", subject: "" });
  const [emailErrors, setEmailErrors] = useState<Partial<Record<keyof ChangeOrderDeliveryValues, string>>>({});
  const shareAttempt = useRef<{ key: string; id: string } | null>(null);
  const inFlight = useRef(false);
  const attempt = useRef<{ payload: string; id: string } | null>(null);
  const payload = changeOrderDraftPayload(value, seed.state === "draft" ? seed.draft.basis : seed.editor.agreement.basis);
  const fingerprint = JSON.stringify(payload);
  const [saved, setSaved] = useState(fingerprint);
  const dirty = fingerprint !== saved;
  const { review, issue, canReview } = changeOrderDraftReview(seed.editor, payload);
  const orderId = seed.state === "draft" ? seed.id : undefined;
  const reviewDocument = initialReview && seed.state === "draft" ? seed.document : null;
  const editable = seed.state === "new" || seed.canEdit;
  const busy = pending || pendingNavigation;
  const needsReload = conflict || review.pricing.state === "stale";
  const canPublish = seed.state === "draft" && seed.canShare && !!seed.reviewHash && !!onShare;
  const canEmail = seed.state === "draft" && seed.canEmail && canPublish;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function back() {
    if (busy || (dirty && !window.confirm(c.discard))) return;
    onNavigate(estimateChangeOrderPath(workspaceId, estimateId, reviewDocument ? orderId : undefined), !!reviewDocument);
  }

  function reload() {
    if (busy || (dirty && !window.confirm(c.discard))) return;
    setValue(seed.state === "new" ? emptyChangeOrderDraft : changeOrderEditorValues(seed.draft));
    setConflict(false);
    setError("");
    onReload();
  }

  async function save(thenReview: boolean) {
    if (busy || inFlight.current || needsReload || (thenReview && !canReview)) return;
    if (orderId && !dirty) {
      if (thenReview) onNavigate(estimateChangeOrderPath(workspaceId, estimateId, orderId, true), true);
      else setNotice(c.saved);
      return;
    }
    if (!editable) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    setNotice("");
    const request = JSON.stringify([orderId, version, fingerprint]);
    if (attempt.current?.payload !== request) attempt.current = { payload: request, id: crypto.randomUUID() };
    try {
      const result = await onSave(payload, attempt.current.id, orderId ? { orderId, expectedVersion: version } : undefined);
      setSaved(fingerprint);
      setVersion(result.version);
      if (!orderId || thenReview) onNavigate(estimateChangeOrderPath(workspaceId, estimateId, result.orderId, thenReview), true);
      else setNotice(c.saved);
    } catch (caught) {
      const status = caught && typeof caught === "object" && "status" in caught ? caught.status : undefined;
      setConflict(status === 409 || status === 403 || status === 404 || status === 423);
      setError(caught instanceof Error ? caught.message : c.saveError);
      if (status === 401) onNavigate("/login", true);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  async function share(delivery: ShareDelivery) {
    if (busy || inFlight.current || conflict || !confirmed || !canPublish || seed.state !== "draft" || !seed.reviewHash || !onShare) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    const key = JSON.stringify(delivery);
    if (shareAttempt.current?.key !== key) shareAttempt.current = { key, id: crypto.randomUUID() };
    try {
      const result = await onShare(seed.id, seed.version, seed.reviewHash, shareAttempt.current.id, delivery);
      onNavigate(estimateChangeOrderPath(workspaceId, estimateId, result.orderId), true);
    } catch (caught) {
      const status = caught && typeof caught === "object" && "status" in caught ? caught.status : undefined;
      setConflict(status === 409 || status === 404 || status === 422 || status === 423);
      setError(status === 409 ? changeOrderSharingData.stale : caught instanceof Error ? caught.message : "The change order could not be shared.");
      if (status === 401) onNavigate("/login", true);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function sendEmail() {
    if (!canEmail) return;
    const destination = estimateEmailDestinationSchema.safeParse({ recipientEmail: email.email.trim(), subject: email.subject });
    if (!destination.success) {
      const errors = destination.error.flatten().fieldErrors;
      setEmailErrors({
        ...(errors.recipientEmail && { email: "Enter a valid customer email address." }),
        ...(errors.subject && { subject: "Enter a subject without line breaks." }),
      });
      return;
    }
    void share({ mode: "send", ...destination.data });
  }

  if (reviewDocument) {
    return <EstimateCreationFlow step={confirmed ? "send" : "review"} copy={changeOrderCreationFlowCopy} pending={busy} error={error}
      onBack={confirmed ? () => { setConfirmed(false); setError(""); } : back}
      onContinue={() => { setConfirmed(true); setError(""); }} continueDisabled={!canPublish || conflict}
      onPublish={canPublish ? () => { void share({ mode: "publish" }); } : undefined} publishDisabled={conflict}
      onSend={canEmail ? sendEmail : undefined} sendDisabled={conflict}>
      <EstimateChangeOrderPaper document={changeOrderPaperDocument(reviewDocument)} />
      {!canPublish && <p className="m-0 text-sm text-muted">Publishing is unavailable for this draft.</p>}
      {confirmed && (canEmail ? <EstimateChangeOrderDelivery state="draft" value={email} errors={emailErrors} disabled={busy || conflict}
        onChange={value => { setEmail(value); setEmailErrors({}); }} />
        : <p className="m-0 text-sm text-muted">Email delivery is unavailable. You can still publish a customer link.</p>)}
      {conflict && <button type="button" className={`${estimateButton} justify-self-start`} onClick={onReload}>{c.reloadDraft}</button>}
    </EstimateCreationFlow>;
  }

  return <EstimateCreationFlow step="details" copy={changeOrderCreationFlowCopy} showBackOnDetails pending={busy}
    onBack={back} onContinue={() => { void save(true); }}
    onSaveDraft={editable && !needsReload ? () => { void save(false); } : undefined}
    continueDisabled={!canReview || needsReload} error={error || issue} notice={notice}>
    {seed.state === "draft" && <p className="m-0 font-semibold">{seed.number}</p>}
    {!editable && <p className="m-0 text-sm text-muted">{c.readOnly}</p>}
    {conflict && review.pricing.state !== "stale" && <button type="button" className={`${estimateButton} justify-self-start`} onClick={reload}>
      {c.reloadDraft}
    </button>}
    <DraftForm source={changeOrderEditorPresentation(seed.editor)} value={value} review={review} pending={busy} catalog={catalog}
      onChange={editable && !conflict ? next => { setValue(next); setError(""); setNotice(""); } : undefined}
      onReload={reload} />
  </EstimateCreationFlow>;
}
