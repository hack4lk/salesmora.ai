"use client";

import { useRouter } from "next/navigation";
import { FormFeedback } from "@salesmora/ui";
import type { DocumentIntakeCustomer, DocumentIntakeKind } from "../document-intake/document-intake";
import { DocumentIntakePage } from "./document-intake-page";
import { documentIntakeRouteData as c } from "./document-intake-route.data";
import { useDocumentIntakeSearch } from "./document-intake-search";

export type EstimateIntakeRouteProps = {
  workspaceId: string;
  viewerId: string;
  allowedKinds: readonly DocumentIntakeKind[];
  customer?: DocumentIntakeCustomer;
  selectionChanged?: boolean;
};

export function EstimateIntakeRoute({ workspaceId, viewerId, allowedKinds, customer, selectionChanged }: EstimateIntakeRouteProps) {
  const router = useRouter();
  const search = useDocumentIntakeSearch("/api/estimates/intake");
  return <div className="grid gap-4">
    {selectionChanged && <FormFeedback kind="error" message={c.selectionChanged} />}
    <DocumentIntakePage documentType="estimate" workspaceId={workspaceId} viewerId={viewerId}
      allowedKinds={allowedKinds} customer={customer} search={search}
      onContinue={record => {
        const params = new URLSearchParams({ workspace: workspaceId, customerId: record.customer.id });
        if (record.kind === "customer") params.set("parentType", "customer");
        else params.set(`${record.kind}Id`, record.id);
        router.push(`/estimates/new?${params}`);
      }} />
  </div>;
}
