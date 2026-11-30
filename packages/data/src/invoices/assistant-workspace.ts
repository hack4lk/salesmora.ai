import type { Knex } from "knex";
import type { AuthorizationContext } from "@salesmora/contracts";

export async function invoiceAssistantWorkspaceAllowed(trx: Knex.Transaction, context: AuthorizationContext) {
  const workspace = await trx("workspaces")
    .join("workspaceMemberships", "workspaces.id", "workspaceMemberships.workspaceId")
    .where("workspaceMemberships.userId", context.userId)
    .whereNull("workspaces.deletionRequestedAt")
    .orderByRaw('"workspaces"."suspendedAt" IS NOT NULL')
    .orderBy("workspaces.createdAt").orderBy("workspaces.id")
    .first<{ id: string; suspendedAt: Date | null }>("workspaces.id", "workspaces.suspendedAt");
  return workspace?.id === context.workspaceId && !workspace.suspendedAt;
}
