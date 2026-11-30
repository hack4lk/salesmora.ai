"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  invoiceDraftListQuerySchema, invoiceDraftListResultSchema, invoiceListQuerySchema, invoiceListResultSchema,
  type InvoiceListResult, type PendingInvoiceIssuance,
} from "@salesmora/contracts";
import { FormFeedback } from "@salesmora/ui";
import { apiRequest, ApiRequestError } from "../../api/api-request";
import { documentPanel } from "../../documents/document-ui";
import { estimateButton } from "../../estimates/estimate-ui";
import { InvoiceList, type InvoiceDraftListQuery, type InvoiceListView } from "../invoice-draft-list/invoice-draft-list";
import { invoiceListData } from "../invoice-draft-list/invoice-draft-list.data";
import type { InvoiceRecoveryIdentity } from "../invoice-draft-editor/invoice-draft-recovery";
import { invoiceDraftListPageData as c } from "./invoice-draft-list-page.data";
import { listPendingIssuances, subscribeToIssuanceRecovery } from "../invoice-review-page/invoice-issuance-recovery";
import { invoiceReviewPageData as review } from "../invoice-review-page/invoice-review-page.data";
import { InvoiceRecoveryPanel, useInvoiceRecovery } from "../invoice-recovery/invoice-recovery";

type Props = {
  identity: InvoiceRecoveryIdentity;
  canCreate: boolean;
  canRecordPayments: boolean;
  listMode?: "drafts" | "invoices";
  onCreate: () => void;
  onOpen: (invoiceId: string, kind?: "draft" | "issued") => void;
  onReview: (invoiceId: string) => void;
  onRecordPayment: (invoiceId: string) => void;
};
type Loaded =
  | { key: string; mode: "drafts"; result: ReturnType<typeof invoiceDraftListResultSchema.parse> }
  | { key: string; mode: "invoices"; result: InvoiceListResult }
  | { key: string; mode: "drafts" | "invoices"; error: "denied" | "error" };

function resultFor<Row>(
  current: { result: { rows: readonly Row[]; total: number } } | { error: "denied" | "error" } | undefined,
  onRetry: () => void,
) {
  return !current ? { state: "loading" as const }
    : "result" in current ? { state: "ready" as const, rows: current.result.rows, total: current.result.total }
      : current.error === "denied" ? { state: "denied" as const }
        : { state: "error" as const, onRetry };
}

export function InvoiceDraftListPage(props: Props) {
  return <ListPage key={JSON.stringify([props.identity.userId, props.identity.workspaceId, props.listMode ?? "drafts"])} {...props} />;
}

function ListPage({ identity, canCreate, canRecordPayments, listMode = "drafts", onCreate, onOpen, onReview, onRecordPayment }: Props) {
  const [query, setQuery] = useState<InvoiceDraftListQuery>({ search: "", parent: "all", page: 1, pageSize: 25 });
  const [view, setView] = useState<InvoiceListView>("all");
  const [loaded, setLoaded] = useState<Loaded>();
  const [attempt, setAttempt] = useState(0);
  const [issuances, setIssuances] = useState<PendingInvoiceIssuance[] | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryPending, setRecoveryPending] = useState(false);
  const recoveryInFlight = useRef(false);
  const recoverySequence = useRef(0);
  const recovery = useInvoiceRecovery(identity, recoveryOpen, recoveryInFlight, setRecoveryPending,
    () => setAttempt(value => value + 1), invoiceId => onOpen(invoiceId, "draft"));
  const refreshIssuances = useCallback(() => {
    const sequence = ++recoverySequence.current;
    void listPendingIssuances({ userId: identity.userId, workspaceId: identity.workspaceId }).then(records => {
      if (sequence === recoverySequence.current) { setIssuances(records); setStorageError(false); }
    }, () => {
      if (sequence === recoverySequence.current) { setIssuances(null); setStorageError(true); }
    });
  }, [identity.userId, identity.workspaceId]);
  useEffect(() => {
    const sequence = recoverySequence;
    refreshIssuances();
    const unsubscribe = subscribeToIssuanceRecovery(refreshIssuances);
    return () => { sequence.current++; unsubscribe(); };
  }, [refreshIssuances]);
  const { search, parent, page, pageSize } = query;
  const loadFailed = listMode === "invoices" ? invoiceListData.failed : c.loadFailed;
  const key = JSON.stringify([identity.workspaceId, listMode, view, search.trim(), parent, page, pageSize, attempt]);
  useEffect(() => {
    const controller = new AbortController();
    const commonInput = { workspaceId: identity.workspaceId, search: search.trim(), parent, page, pageSize };
    const input = listMode === "invoices"
      ? invoiceListQuerySchema.parse({ ...commonInput, view })
      : invoiceDraftListQuerySchema.parse(commonInput);
    const params = new URLSearchParams({ workspace: input.workspaceId, search: input.search, parent: input.parent,
      page: String(input.page), pageSize: String(input.pageSize) });
    if (listMode === "invoices") params.set("view", view);
    const timer = window.setTimeout(() => {
      const handleResult = (result: {
        query: { workspaceId: string; search: string; parent: string; page: number; pageSize: number };
        rows: readonly unknown[];
        total: number;
      }) => {
        if (controller.signal.aborted) return;
        if (result.query.workspaceId !== input.workspaceId || result.query.search !== input.search ||
            result.query.parent !== input.parent || result.query.page !== input.page || result.query.pageSize !== input.pageSize) throw new Error(c.loadFailed);
        if (listMode === "invoices" && (!("view" in result.query) || result.query.view !== view)) throw new Error(c.loadFailed);
        if (result.total > 0 && result.rows.length === 0 && input.page > 1) {
          const lastPage = Math.ceil(result.total / input.pageSize);
          if (lastPage >= input.page) throw new Error(c.loadFailed);
          setQuery(current => current.search.trim() === input.search && current.parent === input.parent &&
            current.page === input.page && current.pageSize === input.pageSize ? { ...current, page: lastPage } : current);
          return;
        }
        if (result.total > 0 && result.rows.length === 0) throw new Error(c.loadFailed);
        return true;
      };
      const handleFailure = (failure: unknown) => {
        if (!controller.signal.aborted) setLoaded({ key, mode: listMode, error: failure instanceof ApiRequestError &&
          (failure.status === 401 || failure.status === 403 || failure.status === 404) ? "denied" : "error" });
      };
      if (listMode === "invoices") {
        void apiRequest(`/api/invoices?${params}`, {
          signal: controller.signal, parse: raw => invoiceListResultSchema.parse(raw), failureMessage: loadFailed,
        }).then(result => {
          if (handleResult(result)) setLoaded({ key, mode: listMode, result });
        }).catch(handleFailure);
      } else {
        void apiRequest(`/api/invoices?${params}`, {
          signal: controller.signal, parse: raw => invoiceDraftListResultSchema.parse(raw), failureMessage: loadFailed,
        }).then(result => {
          if (handleResult(result)) setLoaded({ key, mode: listMode, result });
        }).catch(handleFailure);
      }
    }, 200);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [identity.workspaceId, listMode, view, search, parent, page, pageSize, attempt, key, loadFailed]);

  const current = loaded?.key === key && loaded.mode === listMode ? loaded : undefined;
  const retry = () => setAttempt(value => value + 1);
  return <div className="grid gap-4">
    {recoveryOpen && <InvoiceRecoveryPanel recovery={recovery} pending={recoveryPending} showEmpty
      onClose={() => setRecoveryOpen(false)} />}
    {(storageError || (issuances && issuances.length > 0)) && <section className={`${documentPanel} grid gap-3`}
      aria-label={review.recoveryListTitle}>
      <h2 className="m-0 text-lg font-semibold">{review.recoveryListTitle}</h2>
      {storageError ? <><FormFeedback kind="error" message={review.storageFailed} />
        <button type="button" className={`${estimateButton} w-fit`} onClick={refreshIssuances}>{review.retry}</button></>
        : <><p className="m-0">{review.recoveryListDescription}</p>
          <ul className="m-0 grid list-none gap-2 p-0">{issuances?.map(item => <li key={item.input.invoiceId}>
            <button type="button" className={estimateButton} onClick={() => onReview(item.input.invoiceId)}>
              {review.recoveryOpen(item.input.invoiceId)}</button>
          </li>)}</ul></>}
    </section>}
    {listMode === "invoices"
      ? <InvoiceList mode="invoices" result={resultFor(current?.mode === "invoices" ? current : undefined, retry)}
        view={view} onViewChange={next => { setView(next); setQuery(currentQuery => ({ ...currentQuery, page: 1 })); }}
        query={query} canCreate={canCreate} onQueryChange={setQuery} onCreate={onCreate} onRecover={() => setRecoveryOpen(true)}
        onOpen={onOpen} canRecordPayments={canRecordPayments} onRecordPayment={onRecordPayment} />
      : <InvoiceList result={resultFor(current?.mode === "drafts" ? current : undefined, retry)}
        query={query} canCreate={canCreate} onQueryChange={setQuery}
        onCreate={onCreate} onRecover={() => setRecoveryOpen(true)} onOpen={invoiceId => onOpen(invoiceId, "draft")} />}
  </div>;
}
