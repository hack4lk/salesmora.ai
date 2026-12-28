"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import { invoiceConversionReviewSchema } from "@salesmora/contracts";
import { FormFeedback, MoneyText, SeafoamButton, StatusBadge } from "@salesmora/ui";
import { isApiAccessError } from "../../api/api-query";
import { documentIntakeData as c } from "./document-intake.data";

export type DocumentIntakeCustomer = {
  id: string;
  name: string;
  email: string;
  serviceAddress: string;
};
export type DocumentIntakeKind = "customer" | "job" | "lead";
export type DocumentIntakeRecord =
  | { kind: "customer"; id: string; customer: DocumentIntakeCustomer }
  | { kind: "job" | "lead"; id: string; number: string; name: string; status: string; customer: DocumentIntakeCustomer | null };
export type DocumentIntakeSearch = (
  query: { workspaceId: string; kind: DocumentIntakeKind; query: string; customerId?: string },
  signal: AbortSignal,
) => Promise<readonly DocumentIntakeRecord[]>;
export type DocumentIntakeEstimate = {
  kind: "estimate";
  id: string;
  number: string;
  name: string;
  status: "accepted";
  revision: number;
  totalCents: number;
  customer: DocumentIntakeCustomer;
};
/** Returns authorized Accepted estimates; the eventual conversion must revalidate their snapshots. */
export type DocumentIntakeEstimateSearch = (
  query: { workspaceId: string; query: string; customerId?: string },
  signal: AbortSignal,
) => Promise<readonly DocumentIntakeEstimate[]>;
export type DocumentIntakeConversionReview = ReturnType<typeof invoiceConversionReviewSchema.parse>;
export type DocumentIntakeProps = {
  documentType: "estimate" | "invoice";
  workspaceId: string;
  viewerId: string;
  customer?: DocumentIntakeCustomer;
  /** Presentation grants only; search and continuation must reauthorize server-side. */
  allowedKinds: readonly DocumentIntakeKind[];
  search: DocumentIntakeSearch;
  onContinue: (record: DocumentIntakeRecord & { customer: DocumentIntakeCustomer }) => void;
  /** Presentation availability only; estimate search and conversion must reauthorize server-side. */
  conversion?: {
    search: DocumentIntakeEstimateSearch;
    direct: {
      review: (estimateId: string, signal: AbortSignal) => Promise<unknown>;
      onConvert: (review: DocumentIntakeConversionReview) => void;
      renderChangeOrderReview?: (review: DocumentIntakeConversionReview) => ReactNode;
      pending?: boolean;
      error?: string;
    };
  };
};
type IntakeRecord = DocumentIntakeRecord | DocumentIntakeEstimate;
type SearchResult =
  | { key: string; state: "ready"; records: readonly IntakeRecord[] }
  | { key: string; state: "error" | "unavailable"; message: string };
type ConversionReviewResult =
  | { key: string; state: "ready"; review: DocumentIntakeConversionReview }
  | { key: string; state: "error" | "unavailable" | "stale"; message: string };

export function InvoiceConversionReview({ review }: { review: DocumentIntakeConversionReview }) {
  return <div className="rounded-xl border border-line bg-canvas p-4 text-sm">
    <strong className="block wrap-anywhere">{c.reviewRevision(review.number, review.revision, review.name)} · <MoneyText cents={review.totalCents} /></strong>
    <p className="mb-0 mt-2 wrap-anywhere">{review.customerAssociationUnverified ? c.currentCustomer : c.customer}: {review.customer.name}</p>
    {review.customerAssociationUnverified && <p className="mb-0 mt-2 leading-6">{c.unverifiedCustomer}</p>}
    {!review.existingInvoice && <p className="mb-0 mt-2 leading-6 text-muted">{c.conversionEffects}</p>}
  </div>;
}

const panel = "min-w-0 rounded-2xl border border-line bg-paper p-6 text-ink";
const button = "min-h-11 max-w-full cursor-pointer rounded-xl border border-line bg-paper px-4 py-2 text-sm font-semibold text-primary wrap-anywhere hover:bg-canvas focus-visible:focus-ring";
const radio = "mt-1 h-4 w-4 shrink-0 accent-primary focus-visible:focus-ring";
const selection = "flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border border-line p-4 has-checked:border-primary has-checked:bg-canvas";
const recordSelection = "flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded-xl border border-line px-4 py-3 has-checked:border-primary has-checked:bg-canvas";

export function DocumentIntake(props: DocumentIntakeProps) {
  return <IntakeContent key={JSON.stringify([props.workspaceId, props.viewerId, props.documentType,
    props.customer?.id, props.allowedKinds, !!props.conversion])} {...props} />;
}

function IntakeContent({ documentType, workspaceId, customer, allowedKinds, search, onContinue, conversion }: DocumentIntakeProps) {
  const id = useId();
  const firstChoice = useRef<HTMLInputElement>(null);
  const [branch, setBranch] = useState<"linked" | "customer" | "estimate" | null>(null);
  const [recordType, setRecordType] = useState<"job" | "lead">(allowedKinds.includes("job") ? "job" : "lead");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<SearchResult>();
  const [reviewResult, setReviewResult] = useState<ConversionReviewResult>();
  const [reviewRetry, setReviewRetry] = useState(0);
  const canConvert = documentType === "invoice" && !!conversion;
  const kind = branch === "customer" ? "customer" : branch === "linked" ? recordType : branch === "estimate" && canConvert ? "estimate" : null;
  const key = JSON.stringify([workspaceId, customer?.id, kind, query, retry]);
  const allowed = kind === "estimate" ? canConvert : kind !== null && allowedKinds.includes(kind);
  const current = result?.key === key ? result : undefined;
  const loading = allowed && !current;
  const records = current?.state === "ready" ? current.records.filter(record =>
    record.kind === kind && (!customer || record.customer?.id === customer.id)) : [];
  const chosen = records.find(record => record.id === selectedId)
    ?? (branch === "customer" && customer ? records.find(record => record.customer?.id === customer.id) : undefined);
  const selectedCustomer = chosen?.customer;
  const canContinue = !!selectedCustomer && allowed && current?.state === "ready";
  const canLink = allowedKinds.includes("job") || allowedKinds.includes("lead");
  const searchEstimates = conversion?.search;
  const reviewEstimate = conversion?.direct?.review;
  const selectedEstimate = chosen?.kind === "estimate" ? chosen : undefined;
  const reviewKey = selectedEstimate && JSON.stringify([key, selectedEstimate, reviewRetry]);
  const currentReview = reviewKey && reviewResult?.key === reviewKey ? reviewResult : undefined;
  const reviewLoading = !!reviewEstimate && !!reviewKey && !currentReview;
  const directPending = !!conversion?.direct?.pending;
  const existingInvoice = currentReview?.state === "ready" ? currentReview.review.existingInvoice : undefined;
  const canSubmit = canContinue && (!selectedEstimate || !conversion?.direct || currentReview?.state === "ready")
    && !directPending && existingInvoice?.state !== "unavailable";
  const convertLabel = existingInvoice?.state === "draft" ? c.openInvoiceDraft
    : existingInvoice?.state === "issued" ? c.openIssuedInvoice : c.convertDraft;

  useEffect(() => {
    if (!allowed || !kind) return;
    const controller = new AbortController();
    const request = { workspaceId, query: query.trim(), ...(customer ? { customerId: customer.id } : {}) };
    const pending = kind === "estimate" && searchEstimates
      ? searchEstimates(request, controller.signal)
      : kind !== "estimate" ? search({ ...request, kind }, controller.signal) : null;
    if (!pending) return () => controller.abort();
    void pending
      .then(records => {
        if (controller.signal.aborted) return;
        if (kind === "estimate" && records.some(record => record.kind !== "estimate"
          || record.status !== "accepted" || !record.customer?.id || !record.id || !record.number
          || !Number.isSafeInteger(record.revision) || record.revision < 1
          || !Number.isSafeInteger(record.totalCents) || record.totalCents < 0)) {
          setResult({ key, state: "error", message: c.invalidEstimates });
        } else setResult({ key, state: "ready", records });
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setResult({ key, state: isApiAccessError(failure) ? "unavailable" : "error",
          message: isApiAccessError(failure) ? c.unavailable : failure instanceof Error ? failure.message : c.loadError });
      });
    return () => controller.abort();
  }, [allowed, kind, query, workspaceId, customer, search, searchEstimates, key]);

  useEffect(() => {
    if (!reviewEstimate || !selectedEstimate || !reviewKey) return;
    const controller = new AbortController();
    void reviewEstimate(selectedEstimate.id, controller.signal).then(value => {
      if (controller.signal.aborted) return;
      const parsed = invoiceConversionReviewSchema.safeParse(value);
      if (!parsed.success) {
        setReviewResult({ key: reviewKey, state: "error", message: c.reviewInvalid });
        return;
      }
      const review = parsed.data;
      if (review.workspaceId !== workspaceId || review.estimateId !== selectedEstimate.id
        || review.number !== selectedEstimate.number || review.name !== selectedEstimate.name
        || review.revision !== selectedEstimate.revision || review.totalCents !== selectedEstimate.totalCents
        || review.customer.id !== selectedEstimate.customer.id || review.customer.name !== selectedEstimate.customer.name) {
        setReviewResult({ key: reviewKey, state: "stale", message: c.reviewChanged });
      } else setReviewResult({ key: reviewKey, state: "ready", review });
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setReviewResult({
        key: reviewKey, state: isApiAccessError(failure) ? "unavailable" : "error",
        message: isApiAccessError(failure) ? c.reviewUnavailable
          : failure instanceof Error ? failure.message : c.reviewLoadError,
      });
    });
    return () => controller.abort();
  }, [reviewEstimate, selectedEstimate, reviewKey, workspaceId]);

  function chooseBranch(value: "linked" | "customer" | "estimate") {
    setBranch(value); setSelectedId(""); setReviewResult(undefined); setQuery("");
  }
  function startOver() {
    setBranch(null); setSelectedId(""); setReviewResult(undefined); setQuery("");
    setRecordType(allowedKinds.includes("job") ? "job" : "lead");
    firstChoice.current?.focus();
  }

  const directChoice = allowedKinds.includes("customer") && <label className={selection}>
    <input ref={canConvert || !canLink ? firstChoice : undefined} type="radio" name={`${id}-connection`} value="customer" checked={branch === "customer"}
      onChange={() => chooseBranch("customer")} className={radio} />
    <span className="min-w-0"><strong className="block text-base font-semibold">{canConvert ? c.invoiceDirect : c.direct}</strong>
      <span className="mt-1 block text-sm leading-6 text-muted">{c.directHelp}</span></span>
  </label>;

  return <div className="grid min-w-0 gap-6">
    {customer && <div className="rounded-xl border border-line bg-canvas p-4 text-sm">
      <strong>{c.context(customer.name)}</strong><p className="mb-0 mt-1 text-muted">{c.contextHelp}</p>
    </div>}
    <div className="grid min-w-0 items-start gap-6 xl:grid-cols-3">
      <section aria-label={c.connection} className={`${panel} xl:col-span-2`}>
        <form onSubmit={event => {
          event.preventDefault();
          if (canContinue && chosen && selectedCustomer) {
            if (chosen.kind === "estimate" && conversion?.direct) {
              if (canSubmit && currentReview?.state === "ready") conversion.direct.onConvert(currentReview.review);
            } else if (chosen.kind !== "estimate") onContinue({ ...chosen, customer: selectedCustomer });
          }
        }}>
          <fieldset disabled={directPending} className="m-0 min-w-0 border-0 p-0">
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className="text-xl font-semibold">{canConvert ? c.invoiceTitle : c.title}</legend>
            <p className="mb-5 mt-2 text-sm leading-6 text-muted">{canConvert ? c.invoiceDescription : c.description}</p>
            {!canLink && !allowedKinds.includes("customer") && !canConvert && <FormFeedback kind="error" message={c.noSources} />}
            <div className={`grid gap-3 ${canConvert && canLink && allowedKinds.includes("customer") ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
              {canConvert && directChoice}
              {canLink && <label className={selection}>
                <input ref={!canConvert || !allowedKinds.includes("customer") ? firstChoice : undefined} type="radio" name={`${id}-connection`} value="linked" checked={branch === "linked"}
                  onChange={() => chooseBranch("linked")} className={radio} />
                <span className="min-w-0"><strong className="block text-base font-semibold">{canConvert ? c.invoiceLinked : c.linked}</strong>
                  <span className="mt-1 block text-sm leading-6 text-muted">{c.linkedHelp}</span></span>
              </label>}
              {!canConvert && directChoice}
              {canConvert && <label className={selection}>
                <input ref={!canLink && !allowedKinds.includes("customer") ? firstChoice : undefined}
                  type="radio" name={`${id}-connection`} value="estimate" checked={branch === "estimate"}
                  onChange={() => chooseBranch("estimate")} className={radio} />
                <span className="min-w-0"><strong className="block text-base font-semibold">{c.convert}</strong>
                  <span className="mt-1 block text-sm leading-6 text-muted">{c.convertHelp}</span></span>
              </label>}
            </div>
          </fieldset>
          {kind && <section aria-labelledby={`${id}-picker`} className="mt-6 grid min-w-0 gap-4 border-t border-line pt-6">
            <h2 id={`${id}-picker`} className="m-0 text-xl font-semibold">{branch === "customer" ? c.customerPicker : branch === "estimate" ? c.estimatePicker : c.picker}</h2>
            {branch === "linked" && <Tabs value={recordType} aria-label={c.recordType} className="border-b border-line"
              onChange={(_, next: "job" | "lead") => { setRecordType(next); setSelectedId(""); setReviewResult(undefined); setQuery(""); }}>
              {(["job", "lead"] as const).filter(type => allowedKinds.includes(type)).map(type =>
                <Tab key={type} id={`${id}-${type}-tab`} value={type} label={c.plural[type]} aria-controls={`${id}-panel`} />)}
            </Tabs>}
            <div id={branch === "linked" ? `${id}-panel` : undefined} role={branch === "linked" ? "tabpanel" : undefined}
              aria-labelledby={branch === "linked" ? `${id}-${recordType}-tab` : undefined}
              tabIndex={branch === "linked" ? 0 : undefined} className="grid min-w-0 gap-4 focus-visible:focus-ring">
            <p className="m-0 text-sm leading-6 text-muted">{branch === "customer" ? c.customerHelp(documentType) : branch === "estimate" ? c.estimatePickerHelp : c.pickerHelp(c.kind[kind])}</p>
            <div>
              <label htmlFor={`${id}-search`} className="mb-2 block text-sm font-semibold">{c.search(c.plural[kind])}</label>
              <input id={`${id}-search`} type="search" value={query} disabled={current?.state === "unavailable"} autoComplete="off"
                maxLength={200}
                placeholder={kind === "customer" ? c.customerPlaceholder : kind === "estimate" ? c.estimatePlaceholder : c.recordPlaceholder}
                onChange={event => { setQuery(event.target.value); setSelectedId(""); setReviewResult(undefined); }}
                className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 py-2 text-base text-ink focus-visible:focus-ring disabled:opacity-50" />
            </div>
            <div aria-busy={loading}>
              {loading ? <p role="status" className="m-0 text-sm text-muted">{c.loading}</p>
                : current?.state === "error" || current?.state === "unavailable" ? <div className="grid justify-items-start gap-3">
                  <FormFeedback kind="error" message={current.message} />
                  {current.state === "error" && <button type="button" className={button} onClick={() => setRetry(value => value + 1)}>{c.retry}</button>}
                </div> : current?.state === "ready" && <>
                  <p role="status" className="mb-3 mt-0 text-sm text-muted">{c.count(records.length, records.length === 1 ? c.kind[kind] : c.plural[kind])}</p>
                  {records.length === 0 ? <div className="rounded-xl border border-dashed border-line bg-canvas p-4">
                    <strong className="text-sm">{c.empty}</strong><p className="mb-0 mt-2 text-sm leading-6 text-muted">{c.emptyHelp}</p>
                  </div> : <fieldset className="m-0 grid min-w-0 gap-3 border-0 p-0">
                    <legend className="mb-3 text-sm font-semibold">{c.available(c.plural[kind])}</legend>
                    {records.map(record => <label key={`${record.kind}:${record.id}`} className={recordSelection}>
                      <input type="radio" name={`${id}-record`} value={record.id} checked={chosen?.id === record.id}
                        onChange={() => { setSelectedId(record.id); setReviewResult(undefined); }} className="h-4 w-4 shrink-0 accent-primary focus-visible:focus-ring" />
                      <span className="flex min-w-0 flex-1 flex-col items-start gap-1 wrap-anywhere sm:flex-row sm:items-center sm:gap-3">
                        <strong className="min-w-0 text-sm font-semibold">{record.kind === "customer" ? record.customer.name : `${record.number} / ${record.name}`}</strong>
                        <span className="min-w-0 text-sm text-muted">{record.kind === "estimate"
                          ? <>{c.revision(record.revision)} / {record.customer.name} / <MoneyText cents={record.totalCents} /></>
                          : record.customer ? `${record.kind === "customer" ? record.customer.email : record.customer.name} / ${record.customer.serviceAddress}` : c.noCustomer}</span>
                      </span>
                      {record.kind !== "customer" && <span className="shrink-0"><StatusBadge label={record.kind === "estimate" ? c.accepted : record.customer ? record.status : c.customerNeeded} tone={record.customer ? "info" : "warning"} /></span>}
                    </label>)}
                  </fieldset>}
                </>}
            </div>
            </div>
          </section>}
          {chosen && !selectedCustomer && <div className="mt-4"><FormFeedback kind="error" message={c.missingCustomer} /></div>}
          {selectedEstimate && conversion?.direct && <div className="mt-5 grid gap-3" aria-busy={reviewLoading || directPending}>
            {reviewLoading ? <p role="status" className="m-0 text-sm text-muted">{c.reviewLoading}</p>
              : currentReview?.state === "ready" ? <>
                <InvoiceConversionReview review={currentReview.review} />
                {existingInvoice?.state === "unavailable" && <FormFeedback kind="error" message={c.unavailableInvoice} />}
                {conversion.direct.renderChangeOrderReview?.(currentReview.review)}
              </>
              : currentReview && <div className="grid justify-items-start gap-3">
                <FormFeedback kind="error" message={currentReview.message} />
                {currentReview.state === "error" && <button type="button" className={button} onClick={() => setReviewRetry(value => value + 1)}>{c.retry}</button>}
                {currentReview.state === "stale" && <button type="button" className={button} onClick={() => { setSelectedId(""); setRetry(value => value + 1); }}>{c.refreshEstimates}</button>}
              </div>}
            {conversion.direct.error && <FormFeedback kind="error" message={conversion.direct.error} />}
            {directPending && <p role="status" className="m-0 text-sm text-muted">{c.conversionCreating}</p>}
          </div>}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
            <button type="button" className={button} onClick={startOver}>{c.startOver}</button>
            <SeafoamButton type="submit" size={14} disabled={!canSubmit} label={branch === "estimate" ? convertLabel : c.continue(documentType)} />
          </div>
          {(!selectedEstimate || !conversion?.direct) && (canContinue || !branch) && <p className="mb-0 mt-3 text-sm leading-6 text-muted">{selectedCustomer && canContinue ? c.ready(selectedCustomer.name) : canConvert ? c.chooseInvoiceStart : c.chooseConnection}</p>}
          </fieldset>
        </form>
      </section>
      <aside aria-labelledby={`${id}-summary`} className={panel}>
        <h2 id={`${id}-summary`} className="m-0 text-lg font-semibold">{c.summary}</h2>
        <dl className="m-0 min-w-0 text-sm">
          {[
            [c.document, c.documentNames[documentType]],
            [c.connectionLabel, !branch ? c.notSelected : branch === "customer" ? c.customerOnly : branch === "estimate" ? chosen?.kind === "estimate" ? `${chosen.number} / ${chosen.name}` : c.chooseEstimate
              : chosen && chosen.kind !== "customer" ? `${chosen.number} / ${chosen.name}` : c.chooseRecord(c.kind[recordType])],
            [c.customer, selectedCustomer?.name ?? customer?.name ?? (chosen ? c.noCustomer : c.notSelected)],
            [c.contact, selectedCustomer?.email ?? c.chooseContact],
          ].map(([label, value]) => <div key={label} className="min-w-0 border-b border-line py-4">
            <dt className="text-muted">{label}</dt><dd className="m-0 mt-1 font-semibold wrap-anywhere">{value}</dd>
          </div>)}
        </dl>
      </aside>
    </div>
  </div>;
}
