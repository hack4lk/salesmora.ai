"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  estimateChangeOrderDecisionHistorySchema, estimateChangeOrderDecisionReceiptSchema, estimateChangeOrderDraftReceiptSchema,
  estimateChangeOrderLinkResultSchema, estimateChangeOrderShareReceiptSchema,
} from "@salesmora/contracts";
import { ApiQueryScopeBoundary } from "../../api/api-query-provider";
import { apiRequest } from "../../api/api-request";
import { useEstimateRequest } from "../use-estimate-request";
import { useEstimateItemsCatalog } from "../estimate-items-editor/use-estimate-items-catalog";
import type { ChangeOrderDecisionActions } from "../estimate-change-order-decision/estimate-change-order-decision-details";
import { estimateChangeOrderApiPath, estimateChangeOrderPath } from "./change-order-editor-data";
import { EstimateChangeOrderEditor, type ChangeOrderEditorSeed, type ChangeOrderShare, type ChangeOrderSave } from "./estimate-change-order-editor";
import { changeOrderDraftData } from "./estimate-change-order-draft.data";

type Props = {
  workspaceId: string; currentUserId: string; estimateId: string; seed: ChangeOrderEditorSeed; initialReview: boolean;
  materials: { browseMaterials: boolean; viewMaterialPrices: boolean };
};

export function EstimateChangeOrderEditorRoute(props: Props) {
  return <ApiQueryScopeBoundary scope={{ workspaceId: props.workspaceId, viewerId: props.currentUserId }}>
    <ConnectedEditor {...props} />
  </ApiQueryScopeBoundary>;
}

function ConnectedEditor({ workspaceId, estimateId, seed, initialReview, materials }: Props) {
  const router = useRouter();
  const request = useEstimateRequest();
  const catalog = useEstimateItemsCatalog(workspaceId, materials, changeOrderDraftData.searchMaterialsError);
  const [pendingNavigation, startTransition] = useTransition();
  const emailQueued = seed.state === "shared" && seed.delivery === "queued";
  useEffect(() => {
    if (!emailQueued) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [emailQueued, router]);
  const save: ChangeOrderSave = (draft, submissionId, binding) => request(
    estimateChangeOrderApiPath(workspaceId, estimateId, binding?.orderId), changeOrderDraftData.saveError,
    { method: binding ? "PUT" : "POST", body: JSON.stringify({ workspaceId, estimateId, submissionId, draft, ...binding }) },
    estimateChangeOrderDraftReceiptSchema.parse,
  );
  const share: ChangeOrderShare = (orderId, expectedVersion, reviewHash, submissionId, delivery) => request(
    estimateChangeOrderApiPath(workspaceId, estimateId, orderId), "The change order could not be shared.",
    { method: "POST", body: JSON.stringify({ workspaceId, estimateId, orderId, expectedVersion, reviewHash, submissionId, ...delivery }) },
    estimateChangeOrderShareReceiptSchema.parse,
  );
  const readLink = async (orderId: string) => {
    const { path } = await apiRequest(estimateChangeOrderApiPath(workspaceId, estimateId, orderId, "link"), {
      failureMessage: "The customer link could not be loaded.", parse: estimateChangeOrderLinkResultSchema.parse,
    });
    return path;
  };
  const decisionActions: ChangeOrderDecisionActions | undefined = seed.state === "shared" ? {
    submit: (command, snapshotHash, submissionId) => request(
      estimateChangeOrderApiPath(workspaceId, estimateId, seed.id, "decision"), "The customer decision could not be saved.",
      { method: "POST", body: JSON.stringify({ ...command, workspaceId, estimateId, snapshotHash, submissionId }) },
      estimateChangeOrderDecisionReceiptSchema.parse,
    ),
    readHistory: cursor => apiRequest(`${estimateChangeOrderApiPath(workspaceId, estimateId, seed.id, "decision")}&beforeVersion=${cursor}`, {
      failureMessage: "Older change order activity could not be loaded.", parse: estimateChangeOrderDecisionHistorySchema.parse,
    }),
    onRecorded: () => startTransition(() => router.push(estimateChangeOrderPath(workspaceId, estimateId))),
    reload: () => startTransition(() => router.refresh()),
  } : undefined;
  const key = seed.state === "shared" ? `${seed.id}:${seed.version}:${seed.status}:${seed.decisionReview.canDecide}:${seed.decisionReview.canCorrectDecision}`
    : `${seed.state === "new" ? "new" : `${seed.id}:${seed.version}`}:${seed.editor.agreement.basis.agreementVersion}:${initialReview}`;
  return <EstimateChangeOrderEditor key={key} workspaceId={workspaceId} estimateId={estimateId} seed={seed} initialReview={initialReview}
    pendingNavigation={pendingNavigation} onSave={save} catalog={catalog} onShare={share} readLink={readLink} decisionActions={decisionActions}
    onNavigate={(href, replace) => startTransition(() => replace ? router.replace(href) : router.push(href))}
    onReload={() => startTransition(() => router.refresh())} />;
}
