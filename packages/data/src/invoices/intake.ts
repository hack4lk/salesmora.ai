import type { Knex } from "knex";
import {
  invoiceCreationContextSchema, invoiceCreationSeedSchema, invoiceIntakeQuerySchema,
  type AuthorizationContext, type PermissionId,
} from "@salesmora/contracts";
import { resolveAuthorizedCollectionScope } from "@salesmora/domain";
import { AuthorizationAccessError, withWorkspaceAuthorization, type WorkspaceIdentity } from "../authorization/store";
import { readCustomerRecordInTransaction } from "../customers/store";
import { memberOptions, readDocumentParentInTransaction } from "../estimates/drafts";
import { readDocumentIntakeInTransaction } from "../estimates/read";
import { InvoiceDraftContextError, requireInvoiceCreation } from "./drafts";

function requireCustomerRead(context: AuthorizationContext) {
  const scope = resolveAuthorizedCollectionScope(context, "customers.read");
  if (!scope.allowed || scope.scope !== "workspace") throw new AuthorizationAccessError();
}

export async function readInvoiceIntake(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoiceIntakeQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    requireInvoiceCreation(context, context.workspaceId);
    requireCustomerRead(context);
    return readDocumentIntakeInTransaction(trx, context, input, {
      readScope: "workspace", creation: { workspace: true, assignedJob: false },
    });
  });
}

export async function readInvoiceCreationSeed(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoiceCreationContextSchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    requireInvoiceCreation(context, input.parentId);
    requireCustomerRead(context);
    const customer = await readCustomerRecordInTransaction(trx, context, input.customerId);
    const { parent, active } = await readDocumentParentInTransaction(trx, context, input.parentType, input.parentId);
    if (customer.archived || !active || parent.customer?.id !== input.customerId) throw new InvoiceDraftContextError();
    return invoiceCreationSeedSchema.parse({
      workspaceId: context.workspaceId, customerId: input.customerId, parent,
      members: await memberOptions(trx, context.workspaceId),
    });
  });
}
