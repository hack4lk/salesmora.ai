"use client";

import { useRef, useState, type ReactNode } from "react";
import type { EstimateChangeOrderDecisionHistoryPage, EstimateChangeOrderDecisionReview } from "@salesmora/contracts";
import { FormFeedback, MoneyText } from "@salesmora/ui";
import { ApiRequestError } from "../../api/api-request";
import { estimateButton } from "../estimate-ui";
import { EstimateChangeOrderDecisionDialog } from "./estimate-change-order-decision-dialog";
import { EstimateChangeOrderDecisionHistory, EstimateChangeOrderDecisionStatus } from "./estimate-change-order-decision-history";
import {
  changeOrderDecisionData as c, type ChangeOrderDecisionCommand, type ChangeOrderDecisionInput,
  type ChangeOrderDecisionReview, type ChangeOrderRecordedDecision,
} from "./estimate-change-order-decision.data";

export type ChangeOrderDecisionActions = {
  submit: (command: ChangeOrderDecisionCommand, snapshotHash: string, submissionId: string) => Promise<unknown>;
  readHistory: (cursor: number) => Promise<EstimateChangeOrderDecisionHistoryPage>;
  onRecorded: () => void;
  reload: () => void;
};

export function EstimateChangeOrderDecisionDetails({ review, actions, children }: {
  review: EstimateChangeOrderDecisionReview;
  actions?: ChangeOrderDecisionActions;
  children: ReactNode;
}) {
  const [dialog, setDialog] = useState<{ review: ChangeOrderDecisionReview; value: ChangeOrderDecisionInput } | null>(null);
  const [pending, setPending] = useState(false);
  const [blocked, setBlocked] = useState("");
  const [error, setError] = useState("");
  const [history, setHistory] = useState(review.history);
  const [historyError, setHistoryError] = useState("");
  const [loadingHistory, setLoadingHistory] = useState(false);
  const saving = useRef(false);
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const { order, today, timezone, decision } = review;
  const source = { state: "ready" as const, order, today, timezone };

  function record(outcome: ChangeOrderRecordedDecision["outcome"]) {
    setError("");
    setDialog({ review: { ...source, mode: "record" }, value: { outcome, decisionDate: today, channel: "", reason: "", note: "" } });
  }

  function correct() {
    if (!decision) return;
    setError("");
    setDialog({
      review: { ...source, mode: "correct", previous: decision, currentAgreedCents: review.agreement.agreedTotalCents },
      value: { ...decision, reason: "" },
    });
  }

  async function save(command: ChangeOrderDecisionCommand) {
    if (!actions || saving.current) return;
    const key = JSON.stringify(command);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    saving.current = true;
    setPending(true);
    setError("");
    try {
      await actions.submit(command, review.snapshotHash, attempt.current.id);
      setDialog(null);
      if (command.mode === "record") actions.onRecorded();
      else actions.reload();
    } catch (caught) {
      const status = caught instanceof ApiRequestError ? caught.status : null;
      if (status === 409 || status === 401 || status === 403 || status === 404 || status === 423) {
        setDialog(null);
        setBlocked(status === 409 ? c.stale : c.denied);
      } else {
        setError(caught instanceof Error ? caught.message : c.live.saveError);
      }
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  async function loadMore() {
    if (!actions || history.nextCursor === null || loadingHistory) return;
    setLoadingHistory(true);
    setHistoryError("");
    try {
      const page = await actions.readHistory(history.nextCursor);
      setHistory(current => ({ ...page, events: [...current.events, ...page.events] }));
    } catch (caught) {
      setHistoryError(caught instanceof Error ? caught.message : "Older change order activity could not be loaded.");
    } finally {
      setLoadingHistory(false);
    }
  }

  return <>
    <EstimateChangeOrderDecisionStatus decision={decision}
      closed={order.status === "expired" || order.status === "withdrawn" ? order.status : undefined}
      onRecord={actions && !pending && !blocked && review.canDecide ? record : undefined}
      onCorrect={actions && !pending && !blocked && review.canCorrectDecision ? correct : undefined} />
    {blocked && <div className="grid justify-items-start gap-3">
      <FormFeedback kind="error" message={blocked} />
      <button type="button" className={estimateButton} onClick={actions?.reload}>Reload change order</button>
    </div>}
    {review.needsBillingReview && review.depositReview && <p className="m-0 text-sm text-muted">
      Needs billing review. The agreed total is <MoneyText cents={review.depositReview.differenceCents} /> below the quoted deposit.
    </p>}
    {children}
    <EstimateChangeOrderDecisionHistory events={history.events} loading={loadingHistory}
      onLoadMore={actions && history.nextCursor !== null ? () => { void loadMore(); } : undefined} />
    {historyError && <FormFeedback kind="error" message={historyError} />}
    {dialog && <EstimateChangeOrderDecisionDialog open review={dialog.review} value={dialog.value} pending={pending}
      error={error} onChange={value => setDialog({ ...dialog, value })} onConfirm={save}
      onClose={() => { if (!saving.current) setDialog(null); }} />}
  </>;
}
