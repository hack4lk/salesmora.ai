"use client";

import { initialInvoiceDraftValues } from "@salesmora/domain";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  invoiceConversionResultSchema, invoiceConversionReviewSchema, invoiceCreationSeedSchema, invoiceDraftEditorContextSchema,
  materialListResultSchema, type MaterialListResult,
} from "@salesmora/contracts";
import { FormFeedback } from "@salesmora/ui";
import { apiRequest, ApiRequestError } from "../../api/api-request";
import type { DocumentIntakeCustomer, DocumentIntakeKind, DocumentIntakeProps } from "../../documents/document-intake/document-intake";
import { InvoiceIntakeRoute } from "../../documents/document-intake-page/invoice-intake-route";
import { estimateButton } from "../../estimates/estimate-ui";
import type { EstimateItemsCatalog } from "../../estimates/estimate-items-editor/estimate-items-editor";
import type { MaterialPickerOption } from "../../materials/material-picker/material-picker";
import { InvoiceChangeOrderReview } from "../invoice-change-order-review/invoice-change-order-review";
import { InvoiceDraftEditor } from "../invoice-draft-editor/invoice-draft-editor";
import { listPendingInvoices, removePendingInvoice, savePendingInvoice, type InvoiceRecoveryIdentity,
  type PendingInvoiceSubmission } from "../invoice-draft-editor/invoice-draft-recovery";
import { invoiceCreatePageData as c } from "./invoice-create-page.data";

type Selection = Parameters<DocumentIntakeProps["onContinue"]>[0];
type Seed = ReturnType<typeof invoiceCreationSeedSchema.parse>;
type Review = ReturnType<typeof invoiceConversionReviewSchema.parse>;
type Phase =
  | { kind: "intake"; selectionChanged: boolean; recoveryNotice?: string }
  | { kind: "loading"; selection: Selection }
  | { kind: "error"; selection: Selection; message: string }
  | { kind: "editor"; selection: Selection; seed: Seed }
  | { kind: "reopening"; invoiceId: string }
  | { kind: "reopen-error"; invoiceId: string; message: string }
  | { kind: "reopened"; invoiceId: string; context: ReturnType<typeof invoiceDraftEditorContextSchema.parse> };

type Props = {
  identity: InvoiceRecoveryIdentity;
  allowedKinds: readonly DocumentIntakeKind[];
  canConvert?: boolean;
  canBrowseMaterials?: boolean;
  canViewMaterialPrices?: boolean;
  customer?: DocumentIntakeCustomer;
  onNavigate: (href: string) => void;
  onSaved?: (invoiceId: string) => void;
  initialInvoiceId?: string;
  onExit?: () => void;
};

export function InvoiceCreatePage(props: Props) {
  return <CreatePage key={JSON.stringify([props.identity.userId, props.identity.workspaceId, props.initialInvoiceId])} {...props} />;
}

function CreatePage({
  identity, allowedKinds, canConvert = false, canBrowseMaterials = false, canViewMaterialPrices = false,
  customer, onNavigate, onSaved, initialInvoiceId, onExit,
}: Props) {
  const [phase, setPhase] = useState<Phase>(initialInvoiceId
    ? { kind: "reopening", invoiceId: initialInvoiceId } : { kind: "intake", selectionChanged: false });
  const request = useRef<AbortController | null>(null);
  const converting = useRef(false);
  const mounted = useRef(false);
  const [conversionPending, setConversionPending] = useState(false);
  const [intakeGeneration, setIntakeGeneration] = useState(0);

  const searchCatalog = useCallback(async (query: string, signal: AbortSignal): Promise<MaterialPickerOption[]> => {
    const params = new URLSearchParams({ workspace: identity.workspaceId, q: query, pageSize: "25" });
    const result = await apiRequest<MaterialListResult>(`/api/materials?${params}`, {
      signal, parse: raw => materialListResultSchema.parse(raw), failureMessage: c.materialSearchFailed,
    });
    return result.rows.map(material => ({
      id: material.id, name: material.name, unit: material.unit, sku: material.sku, priceCents: material.priceCents,
    }));
  }, [identity.workspaceId]);
  const catalog = useMemo<EstimateItemsCatalog | undefined>(() => canBrowseMaterials
    ? { search: searchCatalog, canViewPrices: canViewMaterialPrices } : undefined,
  [canBrowseMaterials, canViewMaterialPrices, searchCatalog]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; request.current?.abort(); };
  }, []);

  function choose(selection: Selection) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPhase({ kind: "loading", selection });
    const params = new URLSearchParams({
      workspace: identity.workspaceId, customerId: selection.customer.id, parentType: selection.kind, parentId: selection.id,
    });
    void apiRequest(`/api/invoices/creation-seed?${params}`, {
      signal: controller.signal, parse: raw => invoiceCreationSeedSchema.parse(raw), failureMessage: c.loadFailed,
    }).then(seed => {
      if (controller.signal.aborted) return;
      if (seed.workspaceId !== identity.workspaceId || seed.customerId !== selection.customer.id ||
          seed.parent.type !== selection.kind || seed.parent.id !== selection.id) throw new Error(c.loadFailed);
      setPhase({ kind: "editor", selection, seed });
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiRequestError && (failure.status === 404 || failure.status === 409)) {
        setPhase({ kind: "intake", selectionChanged: true });
      } else {
        setPhase({ kind: "error", selection, message: failure instanceof Error ? failure.message : c.loadFailed });
      }
    });
  }

  const reviewEstimate = useCallback((estimateId: string, signal: AbortSignal) =>
    apiRequest(`/api/invoices/conversion/${encodeURIComponent(estimateId)}/review?workspace=${encodeURIComponent(identity.workspaceId)}`, {
      signal, parse: raw => invoiceConversionReviewSchema.parse(raw), failureMessage: c.conversionLoadFailed,
    }), [identity.workspaceId]);

  function openExistingInvoice(invoice: Review["existingInvoice"]) {
    if (!invoice || invoice.state === "unavailable") return false;
    const suffix = invoice.state === "issued" ? "/review" : "";
    onNavigate(`/invoices/${encodeURIComponent(invoice.invoiceId)}${suffix}?workspace=${encodeURIComponent(identity.workspaceId)}`);
    return true;
  }

  async function confirmConversion(review: Review) {
    if (converting.current) return;
    if (review.existingInvoice) {
      openExistingInvoice(review.existingInvoice);
      return;
    }
    converting.current = true;
    setConversionPending(true);
    const submission: PendingInvoiceSubmission = { version: 2, userId: identity.userId, input: {
      workspaceId: identity.workspaceId, submissionId: crypto.randomUUID(), estimateId: review.estimateId,
      expectedVersion: review.expectedVersion, snapshotHash: review.snapshotHash,
      customerId: review.customer.id, expectedCustomerVersion: review.expectedCustomerVersion,
      parentType: review.parentType, parentId: review.parentId, expectedParentVersion: review.expectedParentVersion,
    } };
    try {
      try {
        if ((await listPendingInvoices(identity)).length) {
          setPhase({ kind: "intake", selectionChanged: false, recoveryNotice: c.conversionPending });
          return;
        }
        await savePendingInvoice(submission);
        const records = await listPendingInvoices(identity);
        if (records.length !== 1 || records[0].input.submissionId !== submission.input.submissionId) {
          setPhase({ kind: "intake", selectionChanged: false, recoveryNotice: c.conversionPending });
          return;
        }
        if (!mounted.current) return;
      } catch {
        setPhase({ kind: "intake", selectionChanged: false, recoveryNotice: c.conversionStorageFailed });
        return;
      }
      try {
        const result = await apiRequest("/api/invoices/conversion", {
          method: "POST", body: { ...submission.input, actorId: submission.userId },
          parse: raw => invoiceConversionResultSchema.parse(raw), failureMessage: c.conversionUncertain,
        });
        if (!mounted.current) return;
        await removePendingInvoice(submission);
        if (result.state === "created") reopen(result.invoiceId);
        else {
          if (result.state === "duplicate") {
            const latest = await reviewEstimate(review.estimateId, AbortSignal.timeout(10000)).catch(() => null);
            if (!mounted.current || openExistingInvoice(latest?.existingInvoice)) return;
          }
          setPhase({ kind: "intake", selectionChanged: false,
            recoveryNotice: result.state === "duplicate" ? c.conversionDuplicate : c.conversionCancelled });
        }
      } catch {
        setPhase({ kind: "intake", selectionChanged: false, recoveryNotice: c.conversionUncertain });
      }
    } finally {
      converting.current = false;
      setConversionPending(false);
      setIntakeGeneration(value => value + 1);
    }
  }

  const loadReopened = useCallback((invoiceId: string) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const workspace = encodeURIComponent(identity.workspaceId);
    void apiRequest(`/api/invoices/${encodeURIComponent(invoiceId)}/editor-context?workspace=${workspace}`, {
      signal: controller.signal, parse: raw => invoiceDraftEditorContextSchema.parse(raw),
      failureMessage: initialInvoiceId ? c.openFailed : c.reopenFailed,
    }).then(context => {
      if (controller.signal.aborted) return;
      if (context.invoiceId !== invoiceId || context.workspaceId !== identity.workspaceId) throw new Error(initialInvoiceId ? c.openFailed : c.reopenFailed);
      setPhase({ kind: "reopened", invoiceId, context });
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setPhase({ kind: "reopen-error", invoiceId,
        message: failure instanceof Error ? failure.message : initialInvoiceId ? c.openFailed : c.reopenFailed });
    });
  }, [identity.workspaceId, initialInvoiceId]);

  function reopen(invoiceId: string) {
    setPhase({ kind: "reopening", invoiceId });
    loadReopened(invoiceId);
  }

  useEffect(() => {
    if (initialInvoiceId) loadReopened(initialInvoiceId);
  }, [initialInvoiceId, loadReopened]);

  function back() {
    request.current?.abort();
    if (initialInvoiceId && onExit) onExit();
    else setPhase({ kind: "intake", selectionChanged: false });
  }

  if (phase.kind === "intake") return <InvoiceIntakeRoute key={intakeGeneration} workspaceId={identity.workspaceId} viewerId={identity.userId}
    allowedKinds={allowedKinds} customer={customer} selectionChanged={phase.selectionChanged} recoveryNotice={phase.recoveryNotice}
    directConversion={canConvert ? {
      review: reviewEstimate, onConvert: review => void confirmConversion(review), pending: conversionPending,
      renderChangeOrderReview: review => review.changeOrders && <InvoiceChangeOrderReview view={review.changeOrders} />,
    } : undefined}
    onContinue={choose} onRecovered={reopen} />;
  if (phase.kind === "reopening" || phase.kind === "reopen-error") return <div className="grid justify-items-start gap-4">
    <p>{initialInvoiceId ? c.draftId(phase.invoiceId) : c.recoveredId(phase.invoiceId)}</p>
    {phase.kind === "reopening" ? <p role="status">{initialInvoiceId ? c.opening : c.reopenLoading}</p> : <FormFeedback kind="error" message={phase.message} />}
    {phase.kind === "reopen-error" && <button type="button" className={estimateButton} onClick={() => reopen(phase.invoiceId)}>{c.retry}</button>}
    <button type="button" className={estimateButton} onClick={back}>{initialInvoiceId ? c.backToList : c.back}</button>
  </div>;
  if (phase.kind === "reopened") {
    const parent = phase.context.parent;
    const linked = parent ? parent.type === "lead" ? { ...parent, type: "lead" as const } : { ...parent, type: parent.type } : null;
    return <InvoiceDraftEditor identity={identity} draft={{ kind: "existing", invoiceId: phase.invoiceId }}
      linkedRecord={linked ? { record: linked } : { record: null, state: "unavailable" }} members={phase.context.members}
      catalog={catalog} onBack={back} onNavigate={onNavigate} onSaved={onSaved} />;
  }
  if (phase.kind === "loading" || phase.kind === "error") return <div className="grid justify-items-start gap-4">
    {phase.kind === "loading" ? <p role="status">{c.loading}</p> : <FormFeedback kind="error" message={phase.message} />}
    {phase.kind === "error" && <button type="button" className={estimateButton} onClick={() => choose(phase.selection)}>{c.retry}</button>}
    <button type="button" className={estimateButton} onClick={back}>{c.back}</button>
  </div>;

  const { seed, selection } = phase;
  const parent = seed.parent;
  const linked = parent.type === "lead" ? { ...parent, type: "lead" as const }
    : { ...parent, type: parent.type };
  return <InvoiceDraftEditor
    identity={identity}
    draft={{ kind: "new", customerId: seed.customerId, parentType: selection.kind, parentId: selection.id, canCreate: true,
      values: { ...initialInvoiceDraftValues(parent, identity.userId), items: [] } }}
    linkedRecord={{ record: linked }} members={seed.members}
      catalog={catalog} onBack={back} onNavigate={onNavigate} onSaved={onSaved} onRecovered={reopen} />;
}
