import type { Knex } from "knex";
import { estimateChangeOrderListSchema, estimateIdSchema, type PermissionId } from "@salesmora/contracts";
import { reviewEstimateChangeOrderPricing } from "@salesmora/domain";
import { withCurrentWorkspaceRead, type WorkspaceIdentity } from "../authorization/store";
import {
  boundOrderSnapshot, changeOrderDraft, changeOrderNumber, loadChangeOrderContext, pendingChangeOrderDecision, type ChangeOrderRow,
} from "./change-order-context";

type ListRow = ChangeOrderRow & {
  content: unknown; contentHash: string; orderVersion: number; expired: boolean | null; decisionDate: string | null;
};

export async function readEstimateChangeOrderList(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], estimateId: string,
) {
  estimateIdSchema.parse(estimateId);
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    const source = await loadChangeOrderContext(trx, context, estimateId);
    const rows = await trx("estimate_change_orders as co")
      .leftJoin("estimate_change_order_snapshots as paper", function () {
        this.on("paper.workspaceId", "co.workspaceId").andOn("paper.orderId", "co.id");
      })
      .leftJoin("estimate_change_order_links as link", function () {
        this.on("link.workspaceId", "co.workspaceId").andOn("link.orderId", "co.id");
      })
      .leftJoin("estimate_change_order_decisions as decision", function () {
        this.on("decision.workspaceId", "co.workspaceId").andOn("decision.orderId", "co.id").andOn("decision.orderVersion", "co.version");
      })
      .where({ "co.workspaceId": context.workspaceId, "co.estimateId": estimateId }).orderBy("co.sequence", "desc")
      .select<ListRow[]>("co.*", "paper.content", "paper.contentHash", "paper.orderVersion",
        trx.raw('(link."expiresAt" <= clock_timestamp()) AS expired'),
        trx.raw(`to_char(decision."decisionDate", 'YYYY-MM-DD') AS "decisionDate"`));
    const effectiveStatus = (row: ListRow) => pendingChangeOrderDecision(row.status) && row.expired ? "expired" : row.status;
    const { originalTotalCents, agreedTotalCents } = source.agreement;
    const orders = rows.filter(row => row.customerId === source.customerId).map(row => {
      const { id, version, decisionDate } = row;
      const number = changeOrderNumber(row.sequence);
      const status = effectiveStatus(row);
      if (row.status === "draft") {
        const draft = changeOrderDraft(row);
        const pricing = reviewEstimateChangeOrderPricing(source.agreement, draft);
        return { id, number, status, version, title: draft.title, decisionDate,
          deltaCents: pricing.state === "ready" ? pricing.deltaCents : null,
          proposedTotalCents: pricing.state === "ready" ? pricing.after.totalCents : null };
      }
      const paper = boundOrderSnapshot(row, row)?.snapshot.document;
      return { id, number, status, version, title: paper?.title ?? "", decisionDate,
        deltaCents: paper?.deltaCents ?? null, proposedTotalCents: paper?.after.totalCents ?? null };
    });
    return estimateChangeOrderListSchema.parse({
      originalTotalCents, acceptedDeltaCents: agreedTotalCents - originalTotalCents, agreedTotalCents, orders,
      canCreate: source.active && source.canCreate &&
        !rows.some(row => effectiveStatus(row) === "draft" || pendingChangeOrderDecision(effectiveStatus(row))),
    });
  });
}
