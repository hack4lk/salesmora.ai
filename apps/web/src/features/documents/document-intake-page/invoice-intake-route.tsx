"use client";

import { useCallback, useRef, useState } from "react";
import { invoiceConversionSearchResultsSchema } from "@salesmora/contracts";
import { FormFeedback } from "@salesmora/ui";
import { apiRequest } from "../../api/api-request";
import { InvoiceRecoveryPanel, useInvoiceRecovery } from "../../invoices/invoice-recovery/invoice-recovery";
import type { DocumentIntakeCustomer, DocumentIntakeKind, DocumentIntakeProps } from "../document-intake/document-intake";
import { DocumentIntakePage } from "./document-intake-page";
import { documentIntakePageData } from "./document-intake-page.data";
import { documentIntakeRouteData as c } from "./document-intake-route.data";
import { useDocumentIntakeSearch } from "./document-intake-search";

export type InvoiceIntakeRouteProps = {
  workspaceId: string;
  viewerId: string;
  allowedKinds: readonly DocumentIntakeKind[];
  customer?: DocumentIntakeCustomer;
  selectionChanged?: boolean;
  recoveryNotice?: string;
  directConversion?: NonNullable<DocumentIntakeProps["conversion"]>["direct"];
  onContinue: DocumentIntakeProps["onContinue"];
  onRecovered: (invoiceId: string) => void;
};

export function InvoiceIntakeRoute(props: InvoiceIntakeRouteProps) {
  return <Intake key={JSON.stringify([props.workspaceId, props.viewerId])} {...props} />;
}

function Intake({ workspaceId, viewerId, allowedKinds, customer, selectionChanged, recoveryNotice, directConversion, onContinue, onRecovered }: InvoiceIntakeRouteProps) {
  const search = useDocumentIntakeSearch("/api/invoices/intake");
  const searchEstimates = useCallback<NonNullable<DocumentIntakeProps["conversion"]>["search"]>(async (query, signal) => {
    const params = new URLSearchParams({ workspace: query.workspaceId, q: query.query,
      ...(query.customerId ? { customerId: query.customerId } : {}) });
    return apiRequest(`/api/invoices/conversion/search?${params}`, {
      signal, parse: raw => invoiceConversionSearchResultsSchema.parse(raw), failureMessage: c.searchError,
    });
  }, []);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const recovery = useInvoiceRecovery({ workspaceId, userId: viewerId }, true, inFlight, setPending, undefined, onRecovered);
  const conversionPending = !!directConversion?.pending;
  const ready = conversionPending || (!pending && !recovery.storageError && recovery.recoveries !== null &&
    recovery.recoveries.length === 0 && !recovery.recoveredInvoiceId);
  return <div className="grid gap-4">
    {!ready && <h1 className="m-0 text-heading font-semibold sm:text-heading-lg">{documentIntakePageData.title("invoice")}</h1>}
    {!conversionPending && <InvoiceRecoveryPanel recovery={recovery} pending={pending} />}
    {recoveryNotice && <p role="status" className="m-0">{recoveryNotice}</p>}
    {selectionChanged && <FormFeedback kind="error" message={c.selectionChanged} />}
    {ready && <DocumentIntakePage documentType="invoice" workspaceId={workspaceId} viewerId={viewerId}
      allowedKinds={allowedKinds} customer={customer} search={search} onContinue={onContinue}
      conversion={directConversion ? { search: searchEstimates, direct: directConversion } : undefined} />
    }
  </div>;
}
