"use client";

import { useEffect, useRef, useState } from "react";
import { invoiceVoidCommandSchema, invoiceVoidReadSchema, invoiceVoidResultSchema } from "@salesmora/contracts";
import { FormFeedback } from "@salesmora/ui";
import { apiRequest, ApiRequestError } from "../../api/api-request";
import { estimateButton } from "../../estimates/estimate-ui";
import type { InvoiceRecoveryIdentity } from "../invoice-draft-editor/invoice-draft-recovery";
import { InvoiceVoidPage } from "./invoice-void-page";

type Invoice = ReturnType<typeof invoiceVoidReadSchema.parse>;
type Phase = { kind: "loading" } | { kind: "unavailable" } | { kind: "error" } | { kind: "ready"; invoice: Invoice };
type Props = { identity: InvoiceRecoveryIdentity; invoiceId: string };
const empty = {
  invoiceId: "", invoiceNumber: "", invoiceName: "", customerName: "", issueDate: "",
  totalCents: 0, canVoid: false, onVoid: () => {},
};

export function InvoiceVoidRoute(props: Props) {
  return <VoidRoute key={JSON.stringify([props.identity.userId, props.identity.workspaceId, props.invoiceId])} {...props} />;
}

function VoidRoute({ identity, invoiceId }: Props) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [refresh, setRefresh] = useState(0);
  const failureAfterRefresh = useRef<string | undefined>(undefined);
  const inFlight = useRef(false);
  const base = `/api/invoices/${encodeURIComponent(invoiceId)}/void`;
  const workspace = encodeURIComponent(identity.workspaceId);
  useEffect(() => {
    const controller = new AbortController();
    void apiRequest(`${base}?workspace=${workspace}`, {
      signal: controller.signal, parse: raw => invoiceVoidReadSchema.parse(raw),
      failureMessage: "Unable to load this invoice.",
    }).then(invoice => {
      if (invoice.workspaceId !== identity.workspaceId || invoice.invoiceId !== invoiceId) {
        throw new Error("Invoice identity does not match.");
      }
      if (!controller.signal.aborted) {
        setFailure(failureAfterRefresh.current);
        failureAfterRefresh.current = undefined;
        setPhase({ kind: "ready", invoice });
      }
    }).catch(error => {
      if (!controller.signal.aborted) setPhase({
        kind: error instanceof ApiRequestError && [401, 403, 404].includes(error.status) ? "unavailable" : "error",
      });
    });
    return () => controller.abort();
  }, [base, workspace, identity.workspaceId, invoiceId, refresh]);

  async function submit(reason: string) {
    if (phase.kind !== "ready" || !phase.invoice.canVoid || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      const input = invoiceVoidCommandSchema.parse({
        workspaceId: identity.workspaceId, invoiceId, expectedSnapshotHash: phase.invoice.snapshotHash, reason,
      });
      const result = await apiRequest(base, {
        method: "POST", body: { ...input, actorId: identity.userId },
        parse: raw => invoiceVoidResultSchema.parse(raw), failureMessage: "Could not confirm the void.",
      });
      if (result.invoiceId !== invoiceId) throw new Error("Invoice identity does not match.");
      failureAfterRefresh.current = undefined;
    } catch (error) {
      if (error instanceof ApiRequestError && [401, 403, 404].includes(error.status)) {
        setPhase({ kind: "unavailable" });
        return;
      }
      failureAfterRefresh.current = error instanceof ApiRequestError && [409, 422].includes(error.status)
        ? error.message : "The void could not be confirmed. Review the current status before trying again.";
    } finally {
      inFlight.current = false;
      setPending(false);
    }
    setPhase({ kind: "loading" });
    setRefresh(value => value + 1);
  }

  if (phase.kind === "loading" || phase.kind === "unavailable") {
    return <InvoiceVoidPage {...empty} status={phase.kind} />;
  }
  if (phase.kind === "error") return <div className="grid justify-items-start gap-3">
    <FormFeedback kind="error" message="Unable to load this invoice." />
    <button type="button" className={estimateButton} onClick={() => {
      setPhase({ kind: "loading" }); setRefresh(value => value + 1);
    }}>Retry</button>
  </div>;
  const { invoice } = phase;
  return <InvoiceVoidPage {...invoice} pending={pending} error={failure} onVoid={reason => { void submit(reason); }} />;
}
