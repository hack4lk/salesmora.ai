import type { Knex } from "knex";
import { aiMaterialPriceInput, aiMaterialInputs, materialQuerySchema, type AIMaterialLookup, type AIReadAuthority, type AuthorizationContext, type MaterialListResult, type MaterialView, type PermissionId } from "@salesmora/contracts";
import { authorize } from "@salesmora/domain";
import { AuthorizationAccessError, withCurrentWorkspaceRead, withWorkspaceAuthorization, type WorkspaceIdentity } from "../authorization/store";

export class MaterialConflictError extends Error {
  constructor(message = "This catalog item changed. Reload its current details before trying again.") { super(message); }
}
export class MaterialValidationError extends Error {}

export type MaterialRow = {
  id: string; workspaceId: string; name: string; sku: string; unit: MaterialView["unit"]; category: string; supplier: string;
  costCents: number; priceCents: number; notes: string; imageUrl: string; sourceUrl: string; status: MaterialView["status"];
  archivedAt: Date | null; version: number; proposedBy: string | null; rejectionReason: string; updatedAt: Date; proposedByName?: string | null;
};

/** What the signed-in user may do with the catalog. Cost and price visibility follow the work-order price permissions. */
export function materialAccess(context: AuthorizationContext) {
  const allowed = (permission: PermissionId) => authorize(context, { permission }).allowed;
  // The price permissions are work-order record grants; a workspace-scoped probe asks whether the role holds them workspace-wide.
  const probe = { kind: "work_order" as const, id: "catalog", workspaceId: context.workspaceId, job: null };
  const priced = (permission: PermissionId) => authorize(context, { permission, resource: probe }).allowed;
  const viewPrices = priced("workorders.view_prices");
  return {
    read: allowed("materials.read"), manage: allowed("materials.manage"), propose: allowed("materials.propose"),
    viewPrices, viewCosts: viewPrices && priced("workorders.view_costs"),
  };
}
export type MaterialAccess = ReturnType<typeof materialAccess>;

export function toMaterialView(row: MaterialRow, access: MaterialAccess, duplicateOf: string | null = null): MaterialView {
  const cost = access.viewCosts ? row.costCents : null, price = access.viewPrices ? row.priceCents : null;
  return {
    id: row.id, name: row.name, sku: row.sku, unit: row.unit, category: row.category, supplier: row.supplier,
    costCents: cost, priceCents: price,
    marginPercent: cost !== null && price !== null && price > 0 ? Math.round(((price - cost) / price) * 1000) / 10 : null,
    notes: row.notes, imageUrl: row.imageUrl, sourceUrl: row.sourceUrl,
    status: row.status, archived: !!row.archivedAt, version: row.version, updatedAt: row.updatedAt.toISOString(),
    proposedByName: row.proposedByName ?? null, rejectionReason: row.rejectionReason, duplicateOf,
  };
}

const like = (value: string) => `%${value.replace(/[\\%_]/g, match => `\\${match}`)}%`;
const sortColumns = { name: "lower(m.name)", category: "lower(m.category)", price: `m."priceCents"`, updatedAt: `m."updatedAt"` } as const;

function catalogRows(trx: Knex.Transaction, workspaceId: string, status: MaterialView["status"], archived = false) {
  const query = trx("materialCatalog as m").where("m.workspaceId", workspaceId).where("m.status", status);
  if (status === "active") {
    if (archived) query.whereNotNull("m.archivedAt");
    else query.whereNull("m.archivedAt");
  }
  return query;
}

export async function lookupAIMaterial(
  db: Knex,
  authority: AIReadAuthority,
  enabled: readonly PermissionId[],
  { sku }: AIMaterialLookup,
) {
  if (authority.grants["materials.read"] !== "enabled") throw new AuthorizationAccessError();
  const identity = { workspaceId: authority.workspace, userId: authority.sub };
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    if (!authorize(context, { permission: "materials.read" }).allowed) throw new AuthorizationAccessError();
    const row: Pick<MaterialRow, "name" | "sku" | "unit"> | undefined = await catalogRows(trx, context.workspaceId, "active")
      .whereRaw("m.sku <> '' and lower(m.sku) = lower(?)", [sku])
      .first("m.name", "m.sku", "m.unit");
    if (!row) throw new AuthorizationAccessError();
    return row;
  });
}

const aiCatalogColumns = ['m.id', 'm.name', 'm.sku', 'm.unit', 'm.category', 'm.supplier', 'm.version'] as const;
type AICatalogRow = Pick<MaterialRow, 'id' | 'name' | 'sku' | 'unit' | 'category' | 'supplier' | 'version'>;

function readAICatalog<T>(
  db: Knex,
  authority: AIReadAuthority,
  enabled: readonly PermissionId[],
  run: (trx: Knex.Transaction, context: AuthorizationContext, access: MaterialAccess) => Promise<T>,
) {
  if (authority.grants['materials.read'] !== 'enabled' || authority.grants['materials.detail'] !== 'enabled')
    throw new AuthorizationAccessError();
  return withCurrentWorkspaceRead(db, { workspaceId: authority.workspace, userId: authority.sub }, enabled, async (trx, context) => {
    const access = materialAccess(context);
    if (!access.read) throw new AuthorizationAccessError();
    return run(trx, context, access);
  });
}

export function searchAIMaterials(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const { q, page, pageSize } = aiMaterialInputs.search_materials.parse(raw);
  return readAICatalog(db, authority, enabled, async (trx, context) => {
    const pattern = like(q);
    const rows: AICatalogRow[] = await catalogRows(trx, context.workspaceId, 'active')
      .where(query => query.whereRaw(`m.name ILIKE ? ESCAPE '\\'`, [pattern])
        .orWhereRaw(`m.sku ILIKE ? ESCAPE '\\'`, [pattern]))
      .select(...aiCatalogColumns).orderByRaw('lower(m.name), m.id')
      .offset((page - 1) * pageSize).limit(pageSize + 1);
    return { rows: rows.slice(0, pageSize), page, pageSize, hasMore: rows.length > pageSize };
  });
}

export function readAIMaterial(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const { materialId } = aiMaterialInputs.get_material.parse(raw);
  return readAICatalog(db, authority, enabled, async (trx, context, access) => {
    const query = trx('materialCatalog as m').where({ 'm.workspaceId': context.workspaceId, 'm.status': 'active', 'm.id': materialId });
    if (!access.manage || authority.grants['materials.manage'] !== 'enabled') query.whereNull('m.archivedAt');
    const item = await query.first<AICatalogRow & Pick<MaterialRow, 'archivedAt'> | undefined>(...aiCatalogColumns, 'm.archivedAt');
    if (!item) throw new AuthorizationAccessError();
    const { archivedAt, ...details } = item;
    return { ...details, archived: !!archivedAt };
  });
}

export async function readMaterials(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown): Promise<MaterialListResult> {
  const query = materialQuerySchema.parse(raw);
  if (query.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const access = materialAccess(context);
    if (!access.read) throw new AuthorizationAccessError();
    // Proposals are visible to approvers, and each proposer sees only their own.
    if (query.status !== "active" && !access.manage && !access.propose) throw new AuthorizationAccessError();
    const ownOnly = query.status !== "active" && !access.manage;
    const archived = access.manage && query.status === "active" && query.archived;
    const base = () => trx("materialCatalog as m").where("m.workspaceId", context.workspaceId);
    const filtered = () => {
      const q = catalogRows(trx, context.workspaceId, query.status, archived);
      if (ownOnly) q.where("m.proposedBy", context.userId);
      if (query.category) q.whereRaw("lower(m.category) = lower(?)", [query.category]);
      if (query.supplier) q.whereRaw("lower(m.supplier) = lower(?)", [query.supplier]);
      if (query.q) q.where(w => { const term = like(query.q); w.whereRaw(`m.name ILIKE ? ESCAPE '\\'`, [term]).orWhereRaw(`m.sku ILIKE ? ESCAPE '\\'`, [term])
        .orWhereRaw(`m.category ILIKE ? ESCAPE '\\'`, [term]).orWhereRaw(`m.supplier ILIKE ? ESCAPE '\\'`, [term]); });
      return q;
    };
    // Prices cannot be sorted by users who cannot see them.
    const sort = query.sort === "price" && !access.viewPrices ? "name" : query.sort;
    const total = Number((await filtered().count({ count: "*" }).first())?.count ?? 0);
    const rows: MaterialRow[] = await filtered().leftJoin("users as p", "p.id", "m.proposedBy")
      .select("m.*", "p.name as proposedByName")
      .orderByRaw(`${sortColumns[sort]} ${query.direction === "desc" ? "DESC" : "ASC"}, m.id`)
      .limit(query.pageSize).offset((query.page - 1) * query.pageSize);
    const duplicates = new Map<string, string>();
    if (access.manage && query.status === "proposed" && rows.length) {
      const found = await trx("materialCatalog as a").join("materialCatalog as m", function join() {
        this.on("m.workspaceId", "a.workspaceId").andOn(trx.raw(`(lower(m.name) = lower(a.name) OR (a.sku <> '' AND lower(m.sku) = lower(a.sku)))`)); })
        .where("a.workspaceId", context.workspaceId).where("a.status", "active").whereIn("m.id", rows.map(row => row.id)).select("m.id as proposalId", "a.name");
      for (const row of found) duplicates.set(row.proposalId, row.name);
    }
    const distinct = async (column: "category" | "supplier") => (await base().where("m.status", "active").whereRaw(`m."${column}" <> ''`).select(`m.${column} as value`).groupBy(`m.${column}`).orderByRaw(`lower(m."${column}")`).limit(200)).map(row => row.value as string);
    const pending = access.manage || access.propose
      ? Number((await base().where("m.status", "proposed").modify(q => { if (!access.manage) q.where("m.proposedBy", context.userId); }).count({ count: "*" }).first())?.count ?? 0) : 0;
    return {
      rows: rows.map(row => toMaterialView(row, access, duplicates.get(row.id) ?? null)), total, page: query.page, pageSize: query.pageSize,
      options: { categories: await distinct("category"), suppliers: await distinct("supplier") }, pendingProposals: pending,
      canManage: access.manage, canPropose: access.propose, canExport: access.manage, canViewPrices: access.viewPrices, canViewCosts: access.viewCosts,
    };
  });
}

export function readAIMaterialPrice(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  if (authority.grants['materials.price.detail'] !== 'enabled') throw new AuthorizationAccessError();
  const { materialId } = aiMaterialPriceInput.parse(raw);
  return readAICatalog(db, authority, enabled, async (trx, context, access) => {
    if (!access.viewPrices) throw new AuthorizationAccessError();
    const row = await catalogRows(trx, context.workspaceId, 'active').where('m.id', materialId)
      .first<Pick<MaterialRow, 'id' | 'name' | 'sku' | 'unit' | 'priceCents'> | undefined>('m.id', 'm.name', 'm.sku', 'm.unit', 'm.priceCents');
    if (!row) throw new AuthorizationAccessError();
    return row;
  });
}

export function checkAIMaterialExport(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[]) {
  if (authority.grants['materials.export.handoff'] !== 'enabled' || authority.grants['materials.manage'] !== 'enabled')
    throw new AuthorizationAccessError();
  return readAICatalog(db, authority, enabled, async (_trx, _context, access) => {
    if (!access.manage) throw new AuthorizationAccessError();
  });
}
