import { NextResponse } from "next/server";
import { publicInvoiceHeaders, publicInvoiceSource } from "../../../../../server/invoices/public";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { source, status } = await publicInvoiceSource(token);
  return NextResponse.json(source, {
    status,
    headers: {
      ...publicInvoiceHeaders,
      ...(status === 429 ? { "Retry-After": "60" } : {}),
    },
  });
}
