import { NextResponse } from "next/server";
import { createInvoiceDraftSchema, invoiceDraftListQuerySchema, invoiceListQuerySchema } from "@salesmora/contracts";
import { createInvoiceDraft, readInvoiceDraftList, readInvoiceList } from "@salesmora/data";
import { enabledPermissions } from "../../../server/authorization/permissions";
import { bindInvoiceActorBody, invoiceHeaders, invoiceRequest } from "../../../server/invoices/http";
import { database } from "../../../server/workspaces/store";

export function GET(request: Request) {
  return invoiceRequest(request, async identity => {
    const params = new URL(request.url).searchParams;
    const views = params.getAll("view");
    if (views.length > 1) return NextResponse.json({ error: "Check the invoice list filters." }, { status: 422, headers: invoiceHeaders });
    if (views.length === 1) {
      const parsed = invoiceListQuerySchema.safeParse({
        workspaceId: identity.workspaceId, search: params.get("search") ?? "", parent: params.get("parent") ?? "all",
        page: Number(params.get("page") ?? 1), pageSize: Number(params.get("pageSize") ?? 25), view: views[0],
      });
      if (!parsed.success) return NextResponse.json({ error: "Check the invoice list filters." }, { status: 422, headers: invoiceHeaders });
      return NextResponse.json(await readInvoiceList(database(), identity, enabledPermissions, parsed.data), { headers: invoiceHeaders });
    }
    const parsed = invoiceDraftListQuerySchema.safeParse({
      workspaceId: identity.workspaceId, search: params.get("search") ?? "", parent: params.get("parent") ?? "all",
      page: Number(params.get("page") ?? 1), pageSize: Number(params.get("pageSize") ?? 25),
    });
    if (!parsed.success) return NextResponse.json({ error: "Check the invoice list filters." }, { status: 422, headers: invoiceHeaders });
    return NextResponse.json(await readInvoiceDraftList(database(), identity, enabledPermissions, parsed.data), { headers: invoiceHeaders });
  });
}

export function POST(request: Request) {
  return invoiceRequest(request, async (identity, body) => {
    const input = createInvoiceDraftSchema.safeParse(bindInvoiceActorBody(body, identity));
    if (!input.success) return NextResponse.json({ error: "Check the invoice details and try again.", code: "validation" }, { status: 422, headers: invoiceHeaders });
    const result = await createInvoiceDraft(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(result, { status: 201, headers: invoiceHeaders });
  }, true);
}
