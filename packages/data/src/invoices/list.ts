import type { Knex } from "knex";
import {
  aiInvoiceDraftInputs, invoiceDraftListQuerySchema, invoiceDraftListResultSchema, invoiceListQuerySchema, invoiceListResultSchema,
  type AIReadAuthority, type AuthorizationContext, type PermissionId,
} from "@salesmora/contracts";
import { resolveAuthorizedCollectionScope } from "@salesmora/domain";
import { AuthorizationAccessError, withCurrentWorkspaceRead, withWorkspaceAuthorization, type WorkspaceIdentity } from "../authorization/store";
import { readableParents } from "../estimates/read";
import { verifyInvoiceIssuedSnapshot } from "./issuance";
import { activeInvoicePaymentsQuery } from "./payments";
import { invoiceCustomerResponseProjection, type InvoiceCustomerResponseRow } from "./customer-responses";
import { invoiceAssistantWorkspaceAllowed } from "./assistant-workspace";

type ParentType = "customer" | "lead" | "job";
type InvoiceAlias = "i" | "visible";

function requireVisibleParent(
  query: Knex.QueryBuilder, trx: Knex.Transaction, context: AuthorizationContext,
  type: ParentType, invoiceAlias: InvoiceAlias = "i",
) {
  const customerScope = resolveAuthorizedCollectionScope(context, "customers.read");
  if (!customerScope.allowed || customerScope.scope !== "workspace") {
    query.whereRaw("false");
    return;
  }
  query.where(`${invoiceAlias}.parentType`, type).whereExists(trx("customers as c").select(trx.raw("1"))
    .whereRaw(`c."workspaceId" = ${invoiceAlias}."workspaceId" AND c.id = ${invoiceAlias}."customerId"`)
    .whereNull("c.archivedAt"));
  if (type !== "customer") {
    const parent = readableParents(trx, context, type).select(trx.raw("1"))
      .whereRaw(`p."workspaceId" = ${invoiceAlias}."workspaceId" AND p.id = ${invoiceAlias}."${type === "lead" ? "leadId" : "jobId"}" AND p."customerId" = ${invoiceAlias}."customerId"`);
    if (type === "lead") parent.whereNull("p.archivedAt");
    query.whereExists(parent);
  }
}

function visibleQuery(trx: Knex.Transaction, context: AuthorizationContext, invoiceAlias: InvoiceAlias = "i") {
  return trx(`invoices as ${invoiceAlias}`).where(`${invoiceAlias}.workspaceId`, context.workspaceId)
    .andWhere(group => {
      for (const type of ["customer", "lead", "job"] as const) {
        group.orWhere(branch => requireVisibleParent(branch, trx, context, type, invoiceAlias));
      }
    });
}

export async function readInvoiceDraftList(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const input = invoiceDraftListQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const scope = resolveAuthorizedCollectionScope(context, "invoices.read");
    if (!scope.allowed || scope.scope !== "workspace") throw new AuthorizationAccessError();
    const query = trx("invoices as i").where("i.workspaceId", context.workspaceId).whereNotExists(
      trx("invoiceIssuances as issued").select(trx.raw("1"))
        .whereRaw('issued."workspaceId" = i."workspaceId" AND issued."invoiceId" = i.id'),
    );
    if (input.search) query.whereRaw("position(? in lower(i.name)) > 0", [input.search.toLocaleLowerCase("en-US")]);
    if (input.parent !== "all") requireVisibleParent(query, trx, context, input.parent);
    const count = await query.clone().count<{ count: string }[]>({ count: "*" }).first();
    const total = Number(count?.count);
    if (!Number.isSafeInteger(total) || total < 0) throw new Error("Invoice Draft count is invalid.");
    const rows = await query.clone().select<{ id: string; name: string; totalCents: string | null; updatedAt: Date }[]>(
      "i.id", "i.name", "i.totalCents", "i.updatedAt")
      .orderBy("i.updatedAt", "desc").orderBy("i.id", "desc")
      .limit(input.pageSize).offset((input.page - 1) * input.pageSize);
    const contextRows = rows.length ? await visibleQuery(trx, context).whereIn("i.id", rows.map(row => row.id))
      .join("customers as c", function () { this.on("c.workspaceId", "i.workspaceId").andOn("c.id", "i.customerId"); })
      .leftJoin("leads as l", function () { this.on("l.workspaceId", "i.workspaceId").andOn("l.id", "i.leadId"); })
      .leftJoin("jobs as j", function () { this.on("j.workspaceId", "i.workspaceId").andOn("j.id", "i.jobId"); })
      .select<{ id: string; parentType: ParentType; customerName: string; leadNumber: number | null; jobNumber: number | null }[]>(
        "i.id", "i.parentType", "c.name as customerName", "l.leadNumber", "j.jobNumber") : [];
    const byId = new Map(contextRows.map(row => [row.id, row]));
    return invoiceDraftListResultSchema.parse({ query: input, total, rows: rows.map(row => {
      const visible = byId.get(row.id);
      let label: string | null = null;
      if (visible?.parentType === "customer") label = "Customer";
      else if (visible?.parentType === "lead" && visible.leadNumber !== null) label = `Lead · LD-${String(visible.leadNumber).padStart(4, "0")}`;
      else if (visible?.parentType === "job" && visible.jobNumber !== null) label = `Job · J-${String(visible.jobNumber).padStart(4, "0")}`;
      if (visible && !label) throw new Error("Invoice Draft parent display is invalid.");
      const totalCents = row.totalCents === null ? null : Number(row.totalCents);
      if (totalCents !== null && (!Number.isSafeInteger(totalCents) || totalCents < 0)) throw new Error("Invoice Draft total is invalid.");
      return { id: row.id, name: row.name, customerName: visible?.customerName ?? null,
        parent: visible && label ? { type: visible.parentType, label } : null,
        totalCents, updatedAt: row.updatedAt.toISOString() };
    }) });
  });
}

export function searchAIInvoiceDrafts(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const input = aiInvoiceDraftInputs.search_invoice_drafts.parse(raw);
  if (authority.grants['invoices.read'] !== 'workspace' || authority.grants['invoices.draft.detail'] !== 'workspace')
    throw new AuthorizationAccessError();
  const identity = { workspaceId: authority.workspace, userId: authority.sub };
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    if (!await invoiceAssistantWorkspaceAllowed(trx, context)) throw new AuthorizationAccessError();
    const { rows, total } = await readInvoiceDraftList(trx, identity, enabled, {
      ...input, workspaceId: context.workspaceId, parent: "all",
    });
    return {
      rows: rows.map(({ id, name, totalCents, updatedAt }) => ({ id, name, totalCents, updatedAt })),
      page: input.page, pageSize: input.pageSize, hasMore: total > input.page * input.pageSize,
    };
  });
}

export async function readInvoiceList(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown, exactInvoiceId?: string) {
  return invoiceList(db, identity, enabled, raw, { exactInvoiceId });
}

export function searchAIIssuedInvoices(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const { search } = aiInvoiceDraftInputs.search_issued_invoices.parse(raw);
  if (authority.grants['invoices.read'] !== 'workspace' || authority.grants['invoices.issued.detail'] !== 'workspace')
    throw new AuthorizationAccessError();
  const identity = { workspaceId: authority.workspace, userId: authority.sub };
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    if (!await invoiceAssistantWorkspaceAllowed(trx, context)) throw new AuthorizationAccessError();
    const { rows, total } = await invoiceList(trx, identity, enabled, {
      workspaceId: context.workspaceId, search, view: "all", parent: "all", page: 1, pageSize: 25,
    }, { issuedOnly: true });
    return {
      rows: rows.map(({ id, name, number, status, totalCents, dueDate }) => ({ id, name, number, status, totalCents, dueDate })),
      hasMore: total > rows.length,
    };
  });
}

async function invoiceList(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
  { exactInvoiceId, issuedOnly }: { exactInvoiceId?: string; issuedOnly?: boolean },
) {
  const input = invoiceListQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const scope = resolveAuthorizedCollectionScope(context, "invoices.read");
    if (!scope.allowed || scope.scope !== "workspace") throw new AuthorizationAccessError();
    const query = trx("invoices as i").leftJoin("invoiceIssuances as issued", function () {
      this.on("issued.workspaceId", "i.workspaceId").andOn("issued.invoiceId", "i.id");
    }).where("i.workspaceId", context.workspaceId);
    if (exactInvoiceId) query.where("i.id", exactInvoiceId);
    if (issuedOnly) query.whereNotNull("issued.invoiceId");
    if (input.view === "drafts") query.whereNull("issued.invoiceId");
    else if (input.view === "sent") query.whereExists(
      trx("invoiceDeliveries as sentDelivery").select(trx.raw("1"))
        .whereRaw('"sentDelivery"."workspaceId" = "i"."workspaceId" AND "sentDelivery"."invoiceId" = "i"."id"')
        .where("sentDelivery.status", "sent"),
    );
    else if (input.view === "paid") query.whereExists(
      activeInvoicePaymentsQuery(trx).select(trx.raw("1"))
        .whereRaw('payment."workspaceId" = i."workspaceId" AND payment."invoiceId" = i.id'),
    ).whereNotExists(
      trx("invoiceVoids as voided").select(trx.raw("1"))
        .whereRaw('voided."workspaceId" = i."workspaceId" AND voided."invoiceId" = i.id'),
    );
    else if (input.view === "unpaid") query.whereNotNull("issued.invoiceId")
      .whereRaw(`(issued.snapshot->'amounts'->>'totalCents')::bigint > 0`)
      .whereNotExists(
        trx("invoiceVoids as voided").select(trx.raw("1"))
          .whereRaw('voided."workspaceId" = i."workspaceId" AND voided."invoiceId" = i.id'),
      )
      .whereNotExists(
        activeInvoicePaymentsQuery(trx).select(trx.raw("1"))
          .whereRaw('payment."workspaceId" = i."workspaceId" AND payment."invoiceId" = i.id'),
      );
    if (input.parent !== "all") requireVisibleParent(query, trx, context, input.parent);
    if (input.search) {
      const term = input.search.toLocaleLowerCase("en-US");
      query.andWhere(search => {
        search.whereRaw("position(? in lower(i.name)) > 0", [term])
          .orWhereRaw("position(? in lower(issued.snapshot->'content'->>'number')) > 0", [term]);
        const customerScope = resolveAuthorizedCollectionScope(context, "customers.read");
        if (!issuedOnly && customerScope.allowed && customerScope.scope === "workspace") {
          const visibleCustomer = visibleQuery(trx, context, "visible")
            .join("customers as c", function () {
              this.on("c.workspaceId", "visible.workspaceId").andOn("c.id", "visible.customerId");
            })
            .whereRaw("visible.id = i.id")
            .whereRaw("position(? in lower(c.name)) > 0", [term]);
          search.orWhereExists(visibleCustomer);
        }
      });
    }
    const count = await query.clone().count<{ count: string }[]>({ count: "*" }).first();
    const total = Number(count?.count);
    if (!Number.isSafeInteger(total) || total < 0) throw new Error("Invoice list count is invalid.");
    const clock = await trx("workspaces").where({ id: context.workspaceId })
      .select(trx.raw(`to_char(now() AT TIME ZONE "timezone", 'YYYY-MM-DD') AS today`))
      .first<{ today: string }>();
    if (!clock?.today) throw new AuthorizationAccessError();
    const rows = await query.clone().select<{
      id: string; name: string; customerId: string; parentType: ParentType; totalCents: string | null;
      dueDate: string | Date | null; updatedAt: Date; number: number | null; snapshot: unknown;
      snapshotHash: string | null; issuedAt: Date | null;
    }[]>("i.id", "i.name", "i.customerId", "i.parentType", "i.totalCents", "i.dueDate", "i.updatedAt",
      "issued.number", "issued.snapshot", "issued.snapshotHash", "issued.issuedAt")
      .orderByRaw('COALESCE(issued."issuedAt", i."updatedAt") DESC')
      .orderBy("i.id", "desc").limit(input.pageSize).offset((input.page - 1) * input.pageSize);
    const deliveryRows = rows.length ? await trx("invoiceDeliveries")
      .where({ workspaceId: context.workspaceId }).whereIn("invoiceId", rows.map(row => row.id))
      .orderBy("queuedAt", "desc").orderBy("id", "desc")
      .select<{ invoiceId: string; status: "queued" | "sent" | "failed" }[]>("invoiceId", "status") : [];
    const activePayments = rows.length ? await activeInvoicePaymentsQuery(trx)
      .where("payment.workspaceId", context.workspaceId)
      .whereIn("payment.invoiceId", rows.map(row => row.id))
      .select<{ invoiceId: string; amountCents: string | number }[]>(
        "payment.invoiceId", "payment.amountCents",
      ) : [];
    const voidRows = rows.length ? await trx("invoiceVoids")
      .where({ workspaceId: context.workspaceId }).whereIn("invoiceId", rows.map(row => row.id))
      .pluck<string[]>("invoiceId") : [];
    const voidIds = new Set(voidRows);
    const responseRows = rows.length ? await trx<InvoiceCustomerResponseRow>("invoiceCustomerResponses")
      .where({ workspaceId: context.workspaceId }).whereIn("invoiceId", rows.map(row => row.id)) : [];
    const customerResponses = new Map(responseRows.map(row => [row.invoiceId, row]));
    const paymentAmounts = new Map<string, number>();
    for (const payment of activePayments) {
      const amount = Number(payment.amountCents);
      if (paymentAmounts.has(payment.invoiceId) || !Number.isSafeInteger(amount) || amount <= 0) {
        throw new Error("Stored invoice payment history is invalid.");
      }
      paymentAmounts.set(payment.invoiceId, amount);
    }
    const latestDelivery = new Map<string, "queued" | "sent" | "failed">();
    const everSent = new Set<string>();
    for (const delivery of deliveryRows) {
      if (delivery.status === "sent") everSent.add(delivery.invoiceId);
      if (!latestDelivery.has(delivery.invoiceId)) latestDelivery.set(delivery.invoiceId, delivery.status);
    }
    const contextRows = rows.length ? await visibleQuery(trx, context).whereIn("i.id", rows.map(row => row.id))
      .join("customers as c", function () { this.on("c.workspaceId", "i.workspaceId").andOn("c.id", "i.customerId"); })
      .leftJoin("leads as l", function () { this.on("l.workspaceId", "i.workspaceId").andOn("l.id", "i.leadId"); })
      .leftJoin("jobs as j", function () { this.on("j.workspaceId", "i.workspaceId").andOn("j.id", "i.jobId"); })
      .select<{ id: string; parentType: ParentType; customerName: string; leadNumber: number | null; jobNumber: number | null }[]>(
        "i.id", "i.parentType", "c.name as customerName", "l.leadNumber", "j.jobNumber") : [];
    const byId = new Map(contextRows.map(row => [row.id, row]));
    return invoiceListResultSchema.parse({ query: input, total, rows: rows.map(row => {
      const visible = byId.get(row.id);
      let label: string | null = null;
      if (visible?.parentType === "customer") label = "Customer";
      else if (visible?.parentType === "lead" && visible.leadNumber !== null) label = `Lead · LD-${String(visible.leadNumber).padStart(4, "0")}`;
      else if (visible?.parentType === "job" && visible.jobNumber !== null) label = `Job · J-${String(visible.jobNumber).padStart(4, "0")}`;
      if (visible && !label) throw new Error("Invoice parent display is invalid.");
      const totalCents = row.totalCents === null ? null : Number(row.totalCents);
      if (totalCents !== null && (!Number.isSafeInteger(totalCents) || totalCents < 0)) throw new Error("Invoice total is invalid.");
      const base = { id: row.id, name: row.name, customerName: visible?.customerName ?? null,
        parent: visible && label ? { type: visible.parentType, label } : null };
      if (row.number === null || row.number === undefined) {
        const dueDate = row.dueDate instanceof Date ? row.dueDate.toISOString().slice(0, 10)
          : row.dueDate === null ? null : String(row.dueDate).slice(0, 10);
        return { ...base, status: "draft" as const, number: null, delivery: "notSent" as const,
          customerResponse: null, dueDate, totalCents };
      }
      if (!row.snapshotHash || row.issuedAt === null || row.issuedAt === undefined) {
        throw new Error("Invoice issuance record is incomplete.");
      }
      const snapshot = verifyInvoiceIssuedSnapshot(row.snapshot, row.number, row.snapshotHash);
      const issuedTotal = snapshot.amounts.totalCents;
      const paymentAmount = paymentAmounts.get(row.id);
      if (paymentAmount !== undefined && paymentAmount !== issuedTotal) {
        throw new Error("Stored invoice payment amount does not match the issued total.");
      }
      if (voidIds.has(row.id) && paymentAmount !== undefined) {
        throw new Error("A void invoice cannot have an active payment.");
      }
      const dueDate = snapshot.content.dueDate;
      const status = voidIds.has(row.id) ? "void" as const : issuedTotal === 0 ? "noPaymentRequired" as const
        : paymentAmount !== undefined ? "paid" as const
          : dueDate < clock.today ? "overdue" as const : "unpaid" as const;
      const delivery = everSent.has(row.id) ? "sent" as const : latestDelivery.get(row.id) ?? "notSent" as const;
      const customerResponse = invoiceCustomerResponseProjection(customerResponses.get(row.id), row.snapshotHash).status;
      return { ...base, status, number: snapshot.content.number, delivery, customerResponse, dueDate, totalCents: issuedTotal };
    }) });
  });
}
