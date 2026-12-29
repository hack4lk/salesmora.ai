"use client";

import { useId } from "react";
import { formatMoney, MoneyText, StatusBadge } from "@salesmora/ui";
import { estimateButton, estimateDate, estimatePanel } from "../estimate-ui";
import {
  estimateChangeOrdersData as c,
  isOpenEstimateChangeOrder,
  type EstimateChangeOrdersView,
} from "./estimate-change-orders.data";

export type EstimateChangeOrdersProps = {
  view: EstimateChangeOrdersView;
  canCreate?: boolean;
  disabled?: boolean;
  onOpenOrder?: (orderId: string) => void;
};

export function EstimateChangeOrderAmount({ cents }: { cents: number | null }) {
  const sign = cents !== null && Number.isSafeInteger(cents) && cents > 0 ? "+" : "";
  return <span className="tabular-nums">{sign}{formatMoney(cents)}</span>;
}

export function EstimateChangeOrders({
  view,
  canCreate = false,
  disabled = false,
  onOpenOrder,
}: EstimateChangeOrdersProps) {
  const id = useId();
  return <section aria-labelledby={`${id}-title`} className={`${estimatePanel} grid gap-4 print:hidden`}>
    <h2 id={`${id}-title`} className="m-0 text-lg font-semibold">{c.title}</h2>
    <dl className="m-0 grid gap-2 rounded-xl bg-canvas p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <dt className="text-muted">{c.originalTotal}</dt>
        <dd className="m-0 font-semibold"><MoneyText cents={view.originalTotalCents} /></dd>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <dt className="text-muted">{c.acceptedDelta}</dt>
        <dd className="m-0 font-semibold"><EstimateChangeOrderAmount cents={view.acceptedDeltaCents} /></dd>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-line pt-2">
        <dt className="font-semibold">{c.agreedTotal}</dt>
        <dd className="m-0 text-xl font-semibold"><MoneyText cents={view.agreedTotalCents} /></dd>
      </div>
    </dl>
    {view.orders.length ? <ul role="list" className="m-0 grid list-none gap-3 p-0">
      {view.orders.map(order => <li key={order.id} className="grid min-w-0 gap-2 border-t border-line pt-3">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="grid min-w-0 gap-1 wrap-anywhere">
            <h3 className="m-0 text-base font-semibold">{order.title}</h3>
            <p className="m-0 text-sm text-muted">
              {order.number}
              {order.decisionDate && <> · <time dateTime={order.decisionDate}>{estimateDate(order.decisionDate)}</time></>}
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 font-semibold">
            <StatusBadge {...c.statuses[order.status]} dot />
            <EstimateChangeOrderAmount cents={order.deltaCents} />
          </div>
        </div>
        {isOpenEstimateChangeOrder(order.status) && order.proposedTotalCents != null && (
          <p className="m-0 text-sm text-muted">
            {c.proposedTotal} <strong className="text-ink"><MoneyText cents={order.proposedTotalCents} /></strong>
          </p>
        )}
        {order.canOpen && onOpenOrder && <button type="button" className={`${estimateButton} justify-self-start`}
          disabled={disabled} aria-label={`${c.open[order.status]} ${order.number}`} onClick={() => onOpenOrder(order.id)}>
          {c.open[order.status]}
        </button>}
      </li>)}
    </ul> : <p className="m-0 text-sm text-muted">{c.empty}{canCreate && <> {c.createHint}</>}</p>}
  </section>;
}
