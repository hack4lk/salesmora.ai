"use client";

import { useEffect, useRef, useState } from "react";
import {
  invoiceDraftDeleteResultSchema, invoiceDraftReadResultSchema, invoiceDraftSaveResultSchema, invoiceDraftValuesSchema,
  type InvoiceAgreedPricing, type InvoiceDraftValues,
} from "@salesmora/contracts";
import { calculateEstimateTotals, invoicePricingMatches, reviewInvoiceDraftAmounts } from "@salesmora/domain";
import { ConfirmDialog } from "@salesmora/ui";
import { apiRequest, ApiRequestError } from "../../api/api-request";
import { guardEstimateUnsavedNavigation } from "../../estimates/estimate-editor-page/estimate-editor-page.preview";
import { validateEstimateDetails } from "../../estimates/estimate-details-card/estimate-details-card.validation";
import { estimateButton } from "../../estimates/estimate-ui";
import { InvoiceChangeOrderReview } from "../invoice-change-order-review/invoice-change-order-review";
import { readInvoiceChangeOrderReview } from "../invoice-change-order-review/invoice-change-order-review.api";
import { invoiceChangeOrderReviewData as coverageCopy } from "../invoice-change-order-review/invoice-change-order-review.data";
import { InvoiceDetailsPage, type InvoiceDetailsPageProps, type InvoiceDetailsPageValues } from "../invoice-details-page/invoice-details-page";
import { invoiceDetailsPageData } from "../invoice-details-page/invoice-details-page.data";
import { invoiceDraftEditorData as c } from "./invoice-draft-editor.data";
import {
  removePendingInvoice, savePendingInvoice,
  type InvoiceRecoveryIdentity, type PendingInvoiceSubmission,
} from "./invoice-draft-recovery";
import { InvoiceRecoveryPanel, useInvoiceRecovery } from "../invoice-recovery/invoice-recovery";

type Parent = { customerId: string; parentType: "customer" | "lead" | "job"; parentId: string };
type NewDraft = Parent & { kind: "new"; values: InvoiceDetailsPageValues; canCreate: boolean };
type ExistingDraft = { kind: "existing"; invoiceId: string };
type Props = {
  draft: NewDraft | ExistingDraft;
  identity: InvoiceRecoveryIdentity;
  linkedRecord: Omit<InvoiceDetailsPageProps["linkedRecord"], "sourceEstimate">;
  members: InvoiceDetailsPageProps["members"];
  catalog?: InvoiceDetailsPageProps["catalog"];
  onBack: () => void;
  onNavigate: (href: string) => void;
  onSaved?: (id: string) => void;
  onRecovered?: (id: string) => void;
};

function apiValues(values: InvoiceDetailsPageValues): unknown {
  return {
    ...values,
    items: values.items.map(item => ({
      description: item.description, quantity: item.quantity, unitPrice: item.unitPrice,
      taxable: item.taxable, included: item.included,
      ...(item.unit !== undefined ? { unit: item.unit } : {}),
      ...(item.catalog ? { catalog: item.catalog } : {}),
    })),
    paymentLink: values.paymentLink.trim(),
  };
}
function editorValues(values: InvoiceDraftValues): InvoiceDetailsPageValues {
  return { ...values, paymentLink: values.paymentLink ?? "",
    items: values.items.map((item, index) => ({ ...item, id: `saved-invoice-item-${index}` })) };
}
function applyAgreedPricing(values: InvoiceDetailsPageValues, pricing: InvoiceAgreedPricing): InvoiceDetailsPageValues {
  return { ...values, totals: pricing.totals,
    items: pricing.items.map((item, index) => ({ ...item, id: `agreed-invoice-item-${index}` })) };
}
const fingerprint = (values: InvoiceDetailsPageValues) => JSON.stringify(values);
type Billing = Extract<Awaited<ReturnType<typeof readInvoiceChangeOrderReview>>, { kind: "draft" }>;

export function InvoiceDraftEditor(props: Props) {
  const draftKey = props.draft.kind === "new" ? `new:${props.draft.customerId}:${props.draft.parentType}:${props.draft.parentId}` : props.draft.invoiceId;
  return <Editor key={`${props.identity.userId}:${props.identity.workspaceId}:${draftKey}`} {...props} />;
}

function Editor({ draft, identity, linkedRecord, members, catalog, onBack, onNavigate, onSaved, onRecovered }: Props) {
  const [values, setValues] = useState<InvoiceDetailsPageValues | null>(draft.kind === "new" ? draft.values : null);
  const [savedFingerprint, setSavedFingerprint] = useState(draft.kind === "new" ? fingerprint(draft.values) : "");
  const [record, setRecord] = useState<(Parent & { id: string; version: number; canEdit: boolean; canDelete?: boolean; contextReady: boolean }) | null>(null);
  const [loading, setLoading] = useState(draft.kind === "existing");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [changeOrders, setChangeOrders] = useState<Billing | "error" | null>(null);
  const [confirmPricing, setConfirmPricing] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [leave, setLeave] = useState<{ href: string } | { back: true } | null>(null);
  const inFlight = useRef(false);
  const invoiceId = draft.kind === "existing" ? draft.invoiceId : null;
  const recovery = useInvoiceRecovery(identity, draft.kind === "new", inFlight, setPending,
    () => setUncertain(false), onRecovered ?? onSaved, () => setError(""));
  const { recoveries, storageError, recoveryMessage, recoveredInvoiceId, setStorageError,
    setRecoveryMessage, refreshRecoveries } = recovery;

  useEffect(() => {
    if (!invoiceId) return;
    const controller = new AbortController();
    void Promise.all([
      apiRequest(`/api/invoices/${encodeURIComponent(invoiceId)}?workspace=${encodeURIComponent(identity.workspaceId)}`, {
        parse: raw => invoiceDraftReadResultSchema.parse(raw), failureMessage: c.loadFailed, signal: controller.signal,
      }),
      readInvoiceChangeOrderReview(identity.workspaceId, invoiceId, controller.signal).catch(() => "error" as const),
    ]).then(([result, billing]) => {
      if (controller.signal.aborted) return;
      if (result.id !== invoiceId) throw new Error(c.loadFailed);
      const loaded = editorValues(result.values);
      const currentBilling = billing === null ? null : billing === "error" || billing.kind !== "draft" || billing.draftVersion !== result.version ? "error" : billing;
      setChangeOrders(currentBilling);
      setValues(currentBilling && currentBilling !== "error" && result.canEdit && currentBilling.pricingStatus === "prior-agreement"
        ? applyAgreedPricing(loaded, currentBilling.agreedPricing) : loaded);
      setSavedFingerprint(fingerprint(loaded));
      setRecord({ id: result.id, version: result.version, canEdit: result.canEdit, canDelete: result.canDelete, contextReady: result.contextState === "ready",
        customerId: result.customerId, parentType: result.parentType, parentId: result.parentId });
      if (result.contextState !== "ready") setNotice(result.contextState === "changed" ? c.stale : c.unavailable);
    }).catch(error => {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : c.loadFailed);
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [invoiceId, identity.workspaceId, loadAttempt]);

  const dirty = values !== null && (fingerprint(values) !== savedFingerprint || uncertain);
  useEffect(() => {
    if (!dirty) return;
    return guardEstimateUnsavedNavigation(href => setLeave({ href }));
  }, [dirty]);

  async function save(continueToReview = false) {
    if (!values || inFlight.current || conflict || (!record && (storageError || recoveredInvoiceId || recoveries === null || recoveries.length > 0))) return;
    const parsed = invoiceDraftValuesSchema.safeParse(apiValues(values));
    if (!parsed.success || !reviewInvoiceDraftAmounts(parsed.data).valid) {
      setShowErrors(true); setError(c.invalid); setNotice("");
      return;
    }
    if (!record && draft.kind !== "new") return;
    const submitted = parsed.data;
    const submission: PendingInvoiceSubmission | null = !record && draft.kind === "new" ? {
      version: 1, userId: identity.userId,
      input: { workspaceId: identity.workspaceId, customerId: draft.customerId, parentType: draft.parentType,
        parentId: draft.parentId, submissionId: crypto.randomUUID(), values: submitted },
    } : null;
    const body = record ? { actorId: identity.userId, workspaceId: identity.workspaceId, expectedVersion: record.version, values: submitted }
      : submission ? { ...submission.input, actorId: submission.userId } : null;
    if (!body) throw new Error("Invoice submission state is unavailable.");
    inFlight.current = true; setPending(true); setError(""); setNotice("");
    let savedId: string | undefined;
    if (submission) {
      try {
        await savePendingInvoice(submission);
        if (!await refreshRecoveries()) throw new Error("Invoice recovery storage is unavailable.");
      } catch {
        setStorageError(true);
        inFlight.current = false; setPending(false);
        return;
      }
    }
    try {
      const result = await apiRequest(record ? `/api/invoices/${encodeURIComponent(record.id)}` : "/api/invoices", {
        method: record ? "PATCH" : "POST", body,
        parse: raw => invoiceDraftSaveResultSchema.parse(raw), failureMessage: c.saveFailed,
      });
      if (record && result.id !== record.id) throw new Error(c.saveFailed);
      const savedValues = { ...editorValues(submitted), items: submitted.items.map((item, index) => ({ ...item, id: values.items[index].id })) };
      const parent = record ?? (draft.kind === "new" ? draft : null);
      if (!parent) throw new Error("Invoice parent context is unavailable.");
      setRecord({ id: result.id, version: result.version, canEdit: record?.canEdit ?? false, canDelete: record?.canDelete, contextReady: true,
        customerId: parent.customerId, parentType: parent.parentType, parentId: parent.parentId });
      setValues(savedValues); setSavedFingerprint(fingerprint(savedValues));
      setUncertain(false); setShowErrors(false); setNotice(c.saved);
      savedId = result.id;
      if (submission) {
        try { await removePendingInvoice(submission); }
        catch { setRecoveryMessage(c.recoveryCleanupFailed); }
        await refreshRecoveries();
      }
      if (!record) {
        try {
          const current = await apiRequest(`/api/invoices/${encodeURIComponent(result.id)}?workspace=${encodeURIComponent(identity.workspaceId)}`, {
            parse: raw => invoiceDraftReadResultSchema.parse(raw), failureMessage: c.loadFailed,
          });
          if (current.id !== result.id || current.customerId !== parent.customerId ||
              current.parentType !== parent.parentType || current.parentId !== parent.parentId) throw new Error(c.loadFailed);
          const loaded = editorValues(current.values);
          setValues(loaded); setSavedFingerprint(fingerprint(loaded));
          setRecord({ id: current.id, version: current.version, canEdit: current.canEdit, canDelete: current.canDelete,
            contextReady: current.contextState === "ready", customerId: current.customerId,
            parentType: current.parentType, parentId: current.parentId });
          if (current.contextState !== "ready") setNotice(current.contextState === "changed" ? c.stale : c.unavailable);
        } catch {
          setNotice(c.savedRefreshFailed);
        }
      }
    } catch (failure) {
      const status = failure instanceof ApiRequestError ? failure.status : undefined;
      const code = failure instanceof ApiRequestError && failure.details && typeof failure.details === "object" &&
        "code" in failure.details ? failure.details.code : undefined;
      if (submission) {
        if (status === 409 && code === "cancelled") {
          try { await removePendingInvoice(submission); setRecoveryMessage(c.recoveryCancelled); }
          catch { setRecoveryMessage(c.recoveryCleanupFailed); }
          await refreshRecoveries();
          setUncertain(false);
        } else {
          setUncertain(true); setError(c.uncertain);
        }
      } else if (status === 409) {
        setConflict(true); setError(code === "stale_context" ? c.stale : c.conflict);
      } else {
        setError(failure instanceof Error ? failure.message : c.saveFailed);
      }
    } finally { inFlight.current = false; setPending(false); }
    if (savedId) {
      if (continueToReview) onNavigate(`/invoices/${encodeURIComponent(savedId)}/review`);
      else onSaved?.(savedId);
    }
  }

  async function deleteDraft() {
    if (!record?.canDelete || inFlight.current) throw new Error(invoiceDetailsPageData.deleteFailed);
    inFlight.current = true;
    setPending(true);
    try {
      const result = await apiRequest(`/api/invoices/${encodeURIComponent(record.id)}`, {
        method: "DELETE", body: { actorId: identity.userId, workspaceId: identity.workspaceId, expectedVersion: record.version },
        parse: invoiceDraftDeleteResultSchema.parse, failureMessage: invoiceDetailsPageData.deleteFailed,
      });
      if (result.id !== record.id) throw new Error(invoiceDetailsPageData.deleteFailed);
      onNavigate(`/invoices?workspace=${encodeURIComponent(identity.workspaceId)}`);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  if (loading) return <p role="status">{c.loading}</p>;
  if (!values) return <div className="grid justify-items-start gap-4">
    {invoiceId && <p>{c.loadId(invoiceId)}</p>}
    <p role="alert">{error || c.loadFailed}</p>
    <button type="button" className={estimateButton} onClick={() => { setError(""); setLoading(true); setLoadAttempt(value => value + 1); }}>{c.loadRetry}</button>
    <button type="button" className={estimateButton} onClick={onBack}>{c.loadBack}</button>
  </div>;
  const parent = record ?? (draft.kind === "new" ? draft : null);
  const linked = linkedRecord.record;
  const linkedMatches = !!parent && !!linked && linkedRecord.state !== "loading" && linkedRecord.state !== "error" &&
    linkedRecord.state !== "unavailable" && linked.type === parent.parentType && linked.id === parent.parentId &&
    (linked.type === "customer" ? linked.id === parent.customerId : linked.customer?.id === parent.customerId) &&
    (!record || record.contextReady);
  const editable = linkedMatches && !conflict && !uncertain && (record ? record.canEdit
    : draft.kind === "new" && draft.canCreate && !storageError && !recoveredInvoiceId && recoveries !== null && recoveries.length === 0);
  const details = showErrors ? validateEstimateDetails(values.details) : undefined;
  if (details?.name) details.name = c.invalidName;
  const billing = changeOrders === "error" ? null : changeOrders;
  const agreedItemsApplied = billing && invoicePricingMatches(values, billing.agreedPricing);
  const invoiceTotalCents = billing ? calculateEstimateTotals({ items: values.items, ...values.totals, deposit: { type: "none" } }).totalCents : null;
  return <>
    {record && recoveryMessage && <p role="status">{recoveryMessage}</p>}
    {draft.kind === "new" && !record && <InvoiceRecoveryPanel recovery={recovery} pending={pending} />}
    <InvoiceDetailsPage values={values} onChange={setValues}
      onDelete={record?.canDelete && !conflict && !uncertain ? deleteDraft : undefined}
      changeOrders={changeOrders === "error" ? <p role="status">{coverageCopy.loadFailed}</p> : billing &&
        <InvoiceChangeOrderReview view={{ ...billing, kind: "editor", invoiceTotalCents }} editorActions={
          agreedItemsApplied ? billing.pricingStatus !== "current" && record?.version === billing.draftVersion && dirty &&
            <p className="m-0 text-sm text-muted">Save the draft or continue to Review to keep the updated invoice items.</p>
            : editable && <button type="button" disabled={pending} className={`${estimateButton} justify-self-start`}
              onClick={() => setConfirmPricing(true)}>Apply accepted change orders</button>
        } />}
      onPreview={record ? () => {
        if (!dirty && !conflict && !uncertain && !inFlight.current) {
          onNavigate(`/invoices/${encodeURIComponent(record.id)}/preview?workspace=${encodeURIComponent(identity.workspaceId)}`);
        }
      } : undefined} previewDisabled={dirty || conflict || uncertain}
      linkedRecord={linkedMatches ? linkedRecord : { record: null, state: "unavailable" }} members={members}
      catalog={catalog} canEdit={editable} canAssignOwner={editable} canViewInternalNotes
      pending={pending} showErrors={showErrors} errors={{ details }} error={error} notice={notice}
      continueDisabled={pending || conflict || uncertain || !(editable || (record && !dirty && linkedMatches))} onContinue={() => {
        if (record && !dirty) onNavigate(`/invoices/${encodeURIComponent(record.id)}/review`);
        else void save(true);
      }} onSaveDraft={!conflict && editable ? () => void save() : undefined}
      onBack={() => dirty ? setLeave({ back: true }) : onBack()} />
    {billing && <ConfirmDialog open={confirmPricing} title="Apply accepted change orders"
      description="This replaces the invoice line items, discount, and tax rate with the accepted agreement. Review the updated amounts before saving."
      confirmLabel="Apply changes" cancelLabel="Cancel" onClose={() => setConfirmPricing(false)} onConfirm={() => {
        setValues(current => current && applyAgreedPricing(current, billing.agreedPricing));
        setConfirmPricing(false);
      }} />}
    <ConfirmDialog open={leave !== null} title={c.leaveTitle}
      description={uncertain ? c.leaveUncertain : c.leaveDescription} confirmLabel={c.discard} cancelLabel={c.stay}
      pending={pending} onClose={() => setLeave(null)} onConfirm={() => {
        const target = leave; setLeave(null);
        if (target && "href" in target) onNavigate(target.href);
        else if (target) onBack();
      }} />
  </>;
}
