"use client";

import { useId } from "react";
import { StatusBadge } from "@salesmora/ui";
import { estimateButton, estimateDate, estimatePanel, estimatePrimary } from "../estimate-ui";
import {
  changeOrderDecisionData as c,
  type ChangeOrderDecisionEvent,
  type ChangeOrderRecordedDecision,
} from "./estimate-change-order-decision.data";

function DecisionDetails({ decision }: { decision: ChangeOrderRecordedDecision }) {
  return <>
    <p className="m-0 text-sm wrap-anywhere">
      {c.outcomes[decision.outcome]} · <time dateTime={decision.decisionDate}>{estimateDate(decision.decisionDate)}</time>
      {" · "}{c.channels[decision.channel]}
    </p>
    {decision.note.trim() && <p className="m-0 whitespace-pre-wrap text-sm text-muted wrap-anywhere">{decision.note}</p>}
  </>;
}

export type EstimateChangeOrderDecisionStatusProps = {
  decision: ChangeOrderRecordedDecision | null;
  closed?: "expired" | "withdrawn";
  onRecord?: (outcome: ChangeOrderRecordedDecision["outcome"]) => void;
  onCorrect?: () => void;
};

export function EstimateChangeOrderDecisionStatus({ decision, closed, onRecord, onCorrect }: EstimateChangeOrderDecisionStatusProps) {
  const id = useId();
  return <section aria-labelledby={`${id}-title`} className={`${estimatePanel} grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center print:hidden`}>
    <div className="grid min-w-0 gap-2">
      <h2 id={`${id}-title`} className="m-0 text-lg font-semibold">{c.status}</h2>
      {closed ? <div><StatusBadge label={closed === "expired" ? "Expired" : "Withdrawn"} tone="neutral" dot /></div> : decision ? <>
        <div><StatusBadge label={c.outcomes[decision.outcome]} tone={decision.outcome === "accepted" ? "success" : "error"} dot /></div>
        <div className="grid gap-1">
          <h3 className="m-0 text-base font-semibold">{c.currentDecision}</h3>
          <DecisionDetails decision={decision} />
        </div>
        {onCorrect && <button type="button" className={`${estimateButton} justify-self-start`} onClick={onCorrect}>{c.correctionTitle}</button>}
      </> : <>
        <div><StatusBadge label={c.awaiting} tone="warning" dot /></div>
        <p className="m-0 text-sm text-muted">{onRecord ? c.awaitingHint : c.readOnly}</p>
      </>}
    </div>
    {!closed && !decision && onRecord && <div className="flex flex-wrap gap-2 sm:justify-end">
      <button type="button" className={estimatePrimary} onClick={() => onRecord("accepted")}>{c.markAccepted}</button>
      <button type="button" className={estimateButton} onClick={() => onRecord("declined")}>{c.markDeclined}</button>
    </div>}
  </section>;
}

export function EstimateChangeOrderDecisionHistory({ events, onLoadMore, loading }: {
  events: readonly ChangeOrderDecisionEvent[]; onLoadMore?: () => void; loading?: boolean;
}) {
  const id = useId();
  return <section aria-labelledby={`${id}-title`} className={`${estimatePanel} grid gap-4 print:hidden`}>
    <h2 id={`${id}-title`} className="m-0 text-lg font-semibold">{c.history}</h2>
    {events.length ? <ol role="list" className="m-0 grid list-none divide-y divide-line p-0">
      {events.map(event => <li key={event.id} className="grid min-w-0 gap-1 py-3 first:pt-0 last:pb-0">
        <h3 className="m-0 text-sm font-semibold">{c.events[event.kind]}</h3>
        {event.kind !== "shared" && <DecisionDetails decision={event.decision} />}
        {event.kind === "corrected" && <dl className="m-0 text-sm">
          <dt className="font-semibold text-muted">{c.reason}</dt>
          <dd className="m-0 whitespace-pre-wrap wrap-anywhere">{event.reason}</dd>
        </dl>}
      </li>)}
    </ol> : <p className="m-0 text-sm text-muted">{c.emptyHistory}</p>}
    {onLoadMore && <button type="button" className={`${estimateButton} justify-self-start`} disabled={loading} onClick={onLoadMore}>
      {loading ? "Loading…" : "Load older activity"}
    </button>}
  </section>;
}
