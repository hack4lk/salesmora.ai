import "server-only";
import { AuthorizationAccessError, WorkspaceSuspendedError } from "@salesmora/data";
import { findWorkspaceRecord } from "../workspaces/store";

export async function requireDefaultInvoiceWorkspace(userId: string, workspaceId: string) {
  const workspace = await findWorkspaceRecord(userId);
  if (!workspace || workspace.id !== workspaceId) throw new AuthorizationAccessError();
  if (workspace.suspendedAt) throw new WorkspaceSuspendedError();
}
