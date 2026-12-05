import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { estimateIdSchema } from "@salesmora/contracts";
import { authorize, resolveAuthorizedCollectionScope } from "@salesmora/domain";
import { AuthorizationAccessError, materialAccess, mayDownloadQuickBooks, readInvoicePreview } from "@salesmora/data";
import { InvoiceAppRoute } from "../../features/invoices/invoice-app-route/invoice-app-route";
import type { DocumentIntakeKind } from "../../features/documents/document-intake/document-intake";
import { WorkspaceShell } from "../../features/workspace/workspace-shell/workspace-shell";
import { auth } from "../auth/auth";
import { getSession } from "../auth/session";
import { authorizedWorkspace, enabledPermissions, workspaceAuthorization, workspaceCapabilities, workspaceNavigationPages } from "../authorization/permissions";
import { database, findWorkspace } from "../workspaces/store";
import { workspaceChatAvailable } from "../chat/config";
import { InvoicePreviewPage } from "../../features/invoices/invoice-preview-page/invoice-preview-page";

async function signOut() {
  "use server";
  await auth.api.signOut({ headers: await headers() });
  redirect("/login");
}

export async function renderInvoicePage(mode: "list" | "new" | "detail" | "review" | "payment" | "void" | "preview", params: Record<string, string | string[] | undefined>, invoiceId?: string) {
  if ((mode === "detail" || mode === "review" || mode === "payment" || mode === "void" || mode === "preview") && !estimateIdSchema.safeParse(invoiceId).success) notFound();
  const session = await getSession();
  if (!session) redirect("/login");
  const workspace = await findWorkspace(session.user.id);
  if (!workspace) redirect("/setup");
  if (params.workspace !== undefined && params.workspace !== workspace.id) notFound();
  const context = await workspaceAuthorization(session.user.id, workspace.id).catch(error => {
    if (error instanceof AuthorizationAccessError) notFound();
    throw error;
  });
  const read = resolveAuthorizedCollectionScope(context, "invoices.read");
  if (!read.allowed || read.scope !== "workspace") notFound();
  const preview = mode === "preview" && invoiceId ? await readInvoicePreview(database(),
    { userId: session.user.id, workspaceId: workspace.id }, enabledPermissions, { workspaceId: workspace.id, invoiceId },
  ).catch(error => {
    if (error instanceof AuthorizationAccessError) notFound();
    throw error;
  }) : null;
  const customer = resolveAuthorizedCollectionScope(context, "customers.read");
  const canCreate = customer.allowed && customer.scope === "workspace" && authorize(context, {
    permission: "invoices.create", resource: { kind: "invoice", id: workspace.id, workspaceId: workspace.id },
  }).allowed;
  const canRecordPayments = authorize(context, {
    permission: "invoices.paymentRecord", resource: { kind: "invoice", id: workspace.id, workspaceId: workspace.id },
  }).allowed;
  const canVoid = authorize(context, {
    permission: "invoices.void", resource: { kind: "invoice", id: workspace.id, workspaceId: workspace.id },
  }).allowed;
  const estimates = resolveAuthorizedCollectionScope(context, "estimates.read");
  const canConvert = canCreate && estimates.allowed && ["workspace", "assigned_job"].includes(estimates.scope);
  const allowedKinds: DocumentIntakeKind[] = [];
  if (canCreate) {
    allowedKinds.push("customer");
    for (const kind of ["job", "lead"] as const) {
      const source = resolveAuthorizedCollectionScope(context, kind === "job" ? "jobs.read" : "leads.read");
      if (source.allowed && (source.scope === "workspace" || source.scope === "assigned")) allowedKinds.push(kind);
    }
  }
  const capabilities = workspaceCapabilities(context);
  const materials = materialAccess(context);
  const canExportQuickBooks = mode === "review" && !!invoiceId && process.env.QUICKBOOKS_EXPORT_ENABLED === "true" &&
    await authorizedWorkspace(session.user.id, workspace.id, false, (trx, current) => mayDownloadQuickBooks(trx, current, invoiceId))
      .catch(error => {
        if (error instanceof AuthorizationAccessError) return false;
        throw error;
      });
  const content = preview ? <InvoicePreviewPage source={preview.source} backHref={
    `/invoices/${encodeURIComponent(preview.invoiceId)}${preview.source.state === "issued" ? "/review" : ""}?workspace=${encodeURIComponent(workspace.id)}`
  } /> : mode === "preview" ? notFound() : <InvoiceAppRoute identity={{ userId: session.user.id, workspaceId: workspace.id }}
    mode={mode} invoiceId={invoiceId} canCreate={canCreate} canConvert={canConvert}
    invoiceListMode="invoices" canRecordPayments={canRecordPayments} canVoid={canVoid} canExportQuickBooks={canExportQuickBooks}
    canBrowseMaterials={materials.read} canViewMaterialPrices={materials.viewPrices} allowedKinds={allowedKinds} />;
  return <WorkspaceShell currentPage="invoices" workspaceId={workspace.id} workspaceName={workspace.businessName}
    user={{ name: session.user.name, email: session.user.email, role: context.membership.role }}
    title={preview || mode === "list" ? undefined : "Invoices"} description={preview || mode === "list" ? undefined : "Create and review invoice Drafts."}
    authorizedPages={await workspaceNavigationPages(context)} assistantAvailable={capabilities.assistant && !preview}
    chatEnabled={!preview && capabilities.assistant && await workspaceChatAvailable(workspace.id)}
    chatSurface={invoiceId ? "invoice.detail" : "invoices.list"}
    chatContext={invoiceId ? { key: `invoice:${invoiceId}`, label: "Invoice", recordRefs: [{ type: "invoice", id: invoiceId }] } : undefined}
    jobNotificationsAvailable={capabilities.jobNotifications} permissionsAvailable={capabilities.permissions}
    ganttAvailable={capabilities.readGantt} billingAvailable={capabilities.billing} contentWidth="full" printChromeHidden={!!preview} onSignOut={signOut}>
    {content}
  </WorkspaceShell>;
}
