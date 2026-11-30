import { NextResponse } from "next/server";
import { invoiceConversionCommandSchema, invoiceConversionResultSchema } from "@salesmora/contracts";
import { resolveInvoiceConversion } from "@salesmora/data";
import { enabledPermissions } from "../../../../../../server/authorization/permissions";
import { bindInvoiceActorBody, invoiceHeaders, invoiceRequest } from "../../../../../../server/invoices/http";
import { database } from "../../../../../../server/workspaces/store";

type RouteContext = { params: Promise<{ submissionId: string }> };

export function POST(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async (identity, body) => {
    const { submissionId } = await params;
    if (!invoiceConversionCommandSchema.shape.submissionId.safeParse(submissionId).success) {
      return NextResponse.json({ error: "This conversion submission is unavailable." }, { status: 404, headers: invoiceHeaders });
    }
    const input = invoiceConversionCommandSchema.safeParse(bindInvoiceActorBody(body, identity));
    if (!input.success || input.data.submissionId !== submissionId) {
      return NextResponse.json({ error: "Check the conversion submission and try again.", code: "validation" },
        { status: 422, headers: invoiceHeaders });
    }
    const result = await resolveInvoiceConversion(database(), identity, enabledPermissions, input.data);
    return NextResponse.json(invoiceConversionResultSchema.parse(result),
      { headers: invoiceHeaders });
  }, true);
}
