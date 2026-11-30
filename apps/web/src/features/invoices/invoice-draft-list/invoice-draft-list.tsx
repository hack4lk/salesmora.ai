"use client";

import { useId, useRef } from "react";
import { DataTable, FormFeedback, MoneyText, Pagination, StatusBadge, type DataTableColumn } from "@salesmora/ui";
import type { InvoiceListQuery as InvoiceListQueryContract, InvoiceListRow } from "@salesmora/contracts";
import { documentInput, documentPanel, documentPrimary } from "../../documents/document-ui";
import { estimatePaperDate } from "../../estimates/estimate-preview-paper/estimate-preview-paper.preview";
import { estimateButton, estimateDate } from "../../estimates/estimate-ui";
import { invoiceDraftListData as c, invoiceListData as list } from "./invoice-draft-list.data";
import { invoiceCustomerResponseData as responseCopy } from "../invoice-customer-response/invoice-customer-response.data";

export type { InvoiceListRow } from "@salesmora/contracts";
type ParentType = "customer" | "job" | "lead";
export type InvoiceDraftListRow = {
  id: string;
  name: string;
  customerName: string | null;
  parent: { type: ParentType; label: string } | null;
  totalCents: number | null;
  updatedAt: string;
};
export type InvoiceDraftListQuery = { search: string; parent: "all" | ParentType; page: number; pageSize: number };
export type InvoiceListView = InvoiceListQueryContract["view"];
type Result<Row> =
  | { state: "loading" | "denied" }
  | { state: "error"; onRetry: () => void }
  | { state: "ready"; rows: readonly Row[]; total: number };
type CommonProps = {
  query: InvoiceDraftListQuery;
  canCreate: boolean;
  onQueryChange: (query: InvoiceDraftListQuery) => void;
  onCreate: () => void;
  onRecover: () => void;
};
export type InvoiceDraftListProps = CommonProps & (
  | { mode?: "drafts"; result: Result<InvoiceDraftListRow>; onOpen: (invoiceId: string) => void }
  | { mode: "invoices"; result: Result<InvoiceListRow>; view: InvoiceListView;
      canRecordPayments: boolean; onRecordPayment: (invoiceId: string) => void;
      onViewChange: (view: InvoiceListView) => void; onOpen: (invoiceId: string, kind: "draft" | "issued") => void }
);

function isParentFilter(value: string): value is InvoiceDraftListQuery["parent"] {
  return value === "all" || value === "customer" || value === "job" || value === "lead";
}

const views = ["all", "drafts", "sent", "unpaid", "paid"] as const satisfies readonly InvoiceListView[];

export function InvoiceList(props: InvoiceDraftListProps) {
  const id = useId();
  const tabList = useRef<HTMLDivElement>(null);
  const { result, query, canCreate, onQueryChange, onCreate, onRecover } = props;
  const tabbed = props.mode === "invoices";
  const activeFilters = query.search.trim() !== "" || query.parent !== "all";
  const updateQuery = (patch: Partial<InvoiceDraftListQuery>) => onQueryChange({ ...query, ...patch });
  type Row = InvoiceDraftListRow | InvoiceListRow;
  const openButton = (row: Row) => <button type="button" className={estimateButton}
    aria-label={c.openLabel(row.name)} onClick={() => {
      if (props.mode === "invoices" && "status" in row) props.onOpen(row.id, row.status === "draft" ? "draft" : "issued");
      else if (props.mode !== "invoices") props.onOpen(row.id);
    }}>{tabbed ? list.open : c.open}</button>;
  const recordPaymentButton = (row: Row) => props.mode === "invoices" && props.view === "unpaid" &&
    props.canRecordPayments && "status" in row && (row.status === "unpaid" || row.status === "overdue")
    ? <button type="button" className={estimateButton} aria-label={list.recordPaymentLabel(row.name)}
      onClick={() => props.onRecordPayment(row.id)}>{list.recordPayment}</button> : null;
  const actions = (row: Row) => <div className="flex flex-wrap gap-2">
    {openButton(row)}{recordPaymentButton(row)}
  </div>;
  const payment = (row: InvoiceListRow) => <StatusBadge label={list.statuses[row.status]}
    tone={row.status === "paid" ? "success" : row.status === "overdue" ? "warning" : row.status === "unpaid" ? "info" : "neutral"} />;
  const email = (row: InvoiceListRow) => <StatusBadge label={list.delivery[row.delivery]}
    tone={row.delivery === "sent" ? "success" : row.delivery === "failed" ? "error" : "neutral"} />;
  const customerResponse = (row: InvoiceListRow) => row.customerResponse === null ? list.notSet
    : <StatusBadge label={responseCopy.statuses[row.customerResponse]}
      tone={row.customerResponse === "accepted" ? "success" : row.customerResponse === "declined" ? "warning" : "info"} />;
  const due = (row: InvoiceListRow) => row.dueDate
    ? <time dateTime={row.dueDate}>{estimatePaperDate(row.dueDate) ?? c.unavailable}</time> : list.notSet;
  const columns: DataTableColumn<Row>[] = [
    { id: "invoice", label: tabbed ? list.list : c.list, render: row => <div className="grid min-w-0 gap-1">
      <strong className="wrap-anywhere">{row.name}</strong><span className="text-sm text-muted">{"status" in row ? row.number ?? c.number : `${c.number} · ${c.draft}`}</span>
    </div> },
    { id: "customer", label: c.customer, render: row => row.customerName ?? c.unavailable },
    { id: "parent", label: c.related, render: row => row.parent?.label ?? c.unavailable },
    ...(tabbed ? [
      { id: "payment", label: list.payment, render: (row: Row) => "status" in row ? payment(row) : null },
      { id: "email", label: list.email, render: (row: Row) => "status" in row ? email(row) : null },
      { id: "response", label: list.response, render: (row: Row) => "status" in row ? customerResponse(row) : null },
    ] : []),
    { id: "total", label: c.amount, render: row => <MoneyText cents={row.totalCents} /> },
    ...(tabbed ? [{ id: "due", label: list.due, render: (row: Row) => "status" in row ? due(row) : null }]
      : [{ id: "updated", label: c.updated, render: (row: Row) => "updatedAt" in row
        ? <time dateTime={row.updatedAt}>{estimateDate(row.updatedAt)}</time> : null }]),
    { id: "action", label: c.action, render: actions },
  ];

  if (result.state === "denied") return <FormFeedback kind="error" message={c.denied} />;
  return <div className="grid min-w-0 gap-6">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="m-0 text-heading font-semibold sm:text-heading-lg">{c.title}</h1>
        <p className="mb-0 mt-2 text-muted">{tabbed ? list.description : c.description}</p></div>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={estimateButton} onClick={onRecover}>{c.recover}</button>
        {canCreate && <button type="button" className={documentPrimary} onClick={onCreate}>{c.create}</button>}
      </div>
    </header>
    <section className={`${documentPanel} grid gap-5`} aria-labelledby={`${id}-title`}>
      <div><h2 id={`${id}-title`} className="m-0 text-lg font-semibold">{tabbed ? list.list : c.list}</h2>
        {!tabbed && <p className="mb-0 mt-1 text-sm text-muted">{c.listDescription}</p>}</div>
      {props.mode === "invoices" && <div ref={tabList} role="tablist" aria-label={list.tabsLabel}
        className="flex min-w-0 flex-wrap gap-2 border-b border-line">
        {views.map(view => <button key={view} type="button" role="tab" id={`${id}-tab-${view}`}
          aria-controls={`${id}-panel`} aria-selected={props.view === view} tabIndex={props.view === view ? 0 : -1}
          onClick={() => props.onViewChange(view)} onKeyDown={event => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const index = views.indexOf(view);
            const next = event.key === "Home" ? 0 : event.key === "End" ? views.length - 1
              : (index + (event.key === "ArrowRight" ? 1 : -1) + views.length) % views.length;
            const button = tabList.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next];
            button?.focus(); button?.click();
          }} className={`min-h-11 rounded-t-lg border-b-[3px] px-3 py-2 text-sm font-semibold focus-visible:focus-ring ${props.view === view
            ? "border-primary text-ink" : "border-transparent text-muted hover:bg-canvas"}`}>{list.tabs[view]}</button>)}
      </div>}
      <div {...(props.mode === "invoices" ? { id: `${id}-panel`, role: "tabpanel",
        "aria-labelledby": `${id}-tab-${props.view}`, tabIndex: 0 } : {})} className="grid min-w-0 gap-5 focus-visible:focus-ring">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-2 text-sm font-semibold" htmlFor={`${id}-search`}>{tabbed ? list.search : c.search}
          <input id={`${id}-search`} type="search" maxLength={200} value={query.search} placeholder={tabbed ? list.searchPlaceholder : c.searchPlaceholder}
            className={documentInput} onChange={event => updateQuery({ search: event.target.value, page: 1 })} /></label>
        <label className="grid gap-2 text-sm font-semibold" htmlFor={`${id}-parent`}>{c.linkedTo}
          <select id={`${id}-parent`} value={query.parent} className={documentInput} onChange={event => {
            if (isParentFilter(event.target.value)) updateQuery({ parent: event.target.value, page: 1 });
          }}>
            <option value="all">{c.allRecords}</option>
            {Object.entries(c.kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
      </div>
      {result.state === "ready" && result.total === 0 && !activeFilters && (!tabbed || (props.mode === "invoices" && props.view === "all"))
        ? <div className="grid justify-items-start gap-3"><h3 className="m-0 text-base font-semibold">{tabbed ? list.emptyTitle : c.emptyTitle}</h3>
          <p className="m-0 text-sm text-muted">{canCreate ? c.emptyDescription : tabbed ? list.emptyReadOnly : c.emptyReadOnly}</p>
          {canCreate && <button type="button" className={documentPrimary} onClick={onCreate}>{c.create}</button>}</div>
        : result.state === "ready" && result.total === 0
          ? <div className="grid justify-items-start gap-3"><p role="status" className="m-0 text-sm text-muted">{tabbed ? list.noResults : c.noResults}</p>
            {activeFilters && <button type="button" className={estimateButton} onClick={() => updateQuery({ search: "", parent: "all", page: 1 })}>{tabbed ? list.clear : c.clear}</button>}</div>
          : <DataTable<Row> caption={tabbed ? list.list : c.list} columns={columns} rows={result.state === "ready" ? result.rows : []}
            getRowId={row => row.id} getRowLabel={row => row.name} constrainHeight={false}
            state={result.state} errorMessage={tabbed ? list.failed : c.failed} onRetry={result.state === "error" ? result.onRetry : undefined}
            renderCard={row => <div className="grid min-w-0 gap-3">
              <div><strong className="wrap-anywhere">{row.name}</strong><p className="mb-0 mt-1 text-sm text-muted">{"status" in row ? row.number ?? c.number : `${c.number} · ${c.draft}`}</p></div>
              <dl className="m-0 grid gap-2 text-sm">
                <div><dt className="text-muted">{c.customer}</dt><dd className="m-0 wrap-anywhere">{row.customerName ?? c.unavailable}</dd></div>
                <div><dt className="text-muted">{c.related}</dt><dd className="m-0 wrap-anywhere">{row.parent?.label ?? c.unavailable}</dd></div>
                {"status" in row && <><div><dt className="text-muted">{list.payment}</dt><dd className="m-0">{payment(row)}</dd></div>
                  <div><dt className="text-muted">{list.email}</dt><dd className="m-0">{email(row)}</dd></div>
                  <div><dt className="text-muted">{list.response}</dt><dd className="m-0">{customerResponse(row)}</dd></div></>}
                <div><dt className="text-muted">{c.amount}</dt><dd className="m-0"><MoneyText cents={row.totalCents} /></dd></div>
                {"status" in row ? <div><dt className="text-muted">{list.due}</dt><dd className="m-0">{due(row)}</dd></div>
                  : <div><dt className="text-muted">{c.updated}</dt><dd className="m-0"><time dateTime={row.updatedAt}>{estimateDate(row.updatedAt)}</time></dd></div>}
              </dl>{actions(row)}
            </div>} />}
      {result.state === "ready" && result.total > 0 && <p role="status" className="m-0 text-sm text-muted">{tabbed ? list.resultCount(result.total) : c.resultCount(result.total)}</p>}
      {result.state === "ready" && result.total > query.pageSize && <Pagination total={result.total} page={query.page} pageSize={query.pageSize}
        label={tabbed ? list.pagination : c.pagination} onPageChange={page => updateQuery({ page })} onPageSizeChange={pageSize => updateQuery({ pageSize, page: 1 })} />}
      </div>
    </section>
  </div>;
}

export { InvoiceList as InvoiceDraftList };
