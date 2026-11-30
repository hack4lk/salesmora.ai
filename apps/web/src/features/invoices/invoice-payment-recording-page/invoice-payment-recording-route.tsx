"use client";

import { useEffect, useRef, useState } from "react";
import {
  invoicePaymentMutationResultSchema,
  invoicePaymentMutationSchema,
  invoicePaymentReadSchema,
} from "@salesmora/contracts";
import { FormFeedback } from "@salesmora/ui";
import { apiRequest, ApiRequestError } from "../../api/api-request";
import { estimateButton } from "../../estimates/estimate-ui";
import type { InvoiceRecoveryIdentity } from "../invoice-draft-editor/invoice-draft-recovery";
import { InvoicePaymentRecordingPage } from "./invoice-payment-recording-page";
import { invoicePaymentRecordingPageData as c } from "./invoice-payment-recording-page.data";

type Payment = ReturnType<typeof invoicePaymentReadSchema.parse>;
type Phase =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "error" }
  | { kind: "ready"; payment: Payment };
type Props = { identity: InvoiceRecoveryIdentity; invoiceId: string };

const loadingPage = {
  status: "loading" as const,
  invoiceNumber: "",
  customerName: "",
  issueDate: "",
  dueDate: "",
  totalCents: 0,
  defaultPaymentDate: "",
  canManagePayments: false,
  onRecordPayment: () => {},
  onReversePayment: () => {},
};

export function InvoicePaymentRecordingRoute(props: Props) {
  return (
    <PaymentRoute
      key={JSON.stringify([
        props.identity.userId,
        props.identity.workspaceId,
        props.invoiceId,
      ])}
      {...props}
    />
  );
}

function PaymentRoute({ identity, invoiceId }: Props) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const inFlight = useRef(false);
  const failureAfterRefresh = useRef<string | undefined>(undefined);
  const base = `/api/invoices/${encodeURIComponent(invoiceId)}/payment`;
  const workspace = encodeURIComponent(identity.workspaceId);

  useEffect(() => {
    const controller = new AbortController();
    void apiRequest(`${base}?workspace=${workspace}`, {
      signal: controller.signal,
      parse: raw => invoicePaymentReadSchema.parse(raw),
      failureMessage: c.loadFailed,
    }).then(payment => {
      if (payment.workspaceId !== identity.workspaceId || payment.invoiceId !== invoiceId) {
        throw new Error(c.loadFailed);
      }
      if (!controller.signal.aborted) {
        setFailure(failureAfterRefresh.current);
        failureAfterRefresh.current = undefined;
        setPhase({ kind: "ready", payment });
      }
    }).catch(error => {
      if (controller.signal.aborted) return;
      setPhase({
        kind: error instanceof ApiRequestError && [401, 403, 404].includes(error.status)
          ? "unavailable"
          : "error",
      });
    });
    return () => controller.abort();
  }, [base, identity.workspaceId, invoiceId, refresh, workspace]);

  async function submit(
    action: { action: "record"; paymentDate: string } |
      { action: "reverse"; expectedPaymentId: string; reason: string },
  ) {
    if (phase.kind !== "ready" || !phase.payment.canManagePayments || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    const payment = phase.payment;
    try {
      const request = invoicePaymentMutationSchema.parse({
        workspaceId: identity.workspaceId,
        invoiceId,
        expectedSnapshotHash: payment.snapshotHash,
        ...action,
      });
      const result = await apiRequest(base, {
        method: "POST",
        body: { ...request, actorId: identity.userId },
        parse: raw => invoicePaymentMutationResultSchema.parse(raw),
        failureMessage: c.actionFailed,
      });
      if (result.invoiceId !== invoiceId ||
          result.action !== (action.action === "record" ? "recorded" : "reversed")) {
        throw new Error(c.actionFailed);
      }
      setPhase({ kind: "loading" });
      setRefresh(value => value + 1);
    } catch (error) {
      if (error instanceof ApiRequestError && [401, 403, 404].includes(error.status)) {
        setPhase({ kind: "unavailable" });
      } else {
        setFailure(error instanceof ApiRequestError && [409, 422].includes(error.status)
          ? error.message
          : c.actionFailed);
        if (error instanceof ApiRequestError && error.status === 409) {
          failureAfterRefresh.current = error.message;
          setPhase({ kind: "loading" });
          setRefresh(value => value + 1);
        }
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  if (phase.kind === "loading") {
    return <InvoicePaymentRecordingPage {...loadingPage} />;
  }
  if (phase.kind === "unavailable") {
    return <InvoicePaymentRecordingPage {...loadingPage} status="unavailable" />;
  }
  if (phase.kind === "error") {
    return (
      <div className="grid justify-items-start gap-3">
        <FormFeedback kind="error" message={c.loadFailed} />
        <button
          type="button"
          className={estimateButton}
          onClick={() => {
            failureAfterRefresh.current = undefined;
            setFailure(undefined);
            setPhase({ kind: "loading" });
            setRefresh(value => value + 1);
          }}
        >
          {c.retry}
        </button>
      </div>
    );
  }
  const { payment } = phase;
  return (
    <InvoicePaymentRecordingPage
      status={payment.status}
      invoiceNumber={payment.invoiceNumber}
      customerName={payment.customerName}
      issueDate={payment.issueDate}
      dueDate={payment.dueDate}
      totalCents={payment.totalCents}
      defaultPaymentDate={payment.defaultPaymentDate}
      paymentDate={payment.paymentDate ?? undefined}
      recordedBy={payment.recordedBy ?? undefined}
      history={payment.history}
      canManagePayments={payment.canManagePayments}
      pending={pending}
      error={failure}
      onRecordPayment={paymentDate => {
        void submit({ action: "record", paymentDate });
      }}
      onReversePayment={reason => {
        if (payment.currentPaymentId) {
          void submit({
            action: "reverse",
            expectedPaymentId: payment.currentPaymentId,
            reason,
          });
        }
      }}
    />
  );
}
