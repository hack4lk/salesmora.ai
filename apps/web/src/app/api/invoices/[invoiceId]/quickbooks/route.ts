import { NextResponse } from 'next/server';
import { quickBooksInvoiceExportCommandSchema, quickBooksInvoiceExportQuerySchema } from '@salesmora/contracts';
import { generateQuickBooksInvoiceExport, previewQuickBooksInvoiceExport } from '@salesmora/data';
import { enabledPermissions } from '../../../../../server/authorization/permissions';
import { bindInvoiceBody, invoiceHeaders, invoiceRequest } from '../../../../../server/invoices/http';
import { database } from '../../../../../server/workspaces/store';

type RouteContext = { params: Promise<{ invoiceId: string }> };
const invalid = () => NextResponse.json({ error: 'Invalid QuickBooks export request.' }, { status: 422, headers: invoiceHeaders });

export function GET(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async identity => {
    const { invoiceId } = await params;
    const input = quickBooksInvoiceExportQuerySchema.safeParse({
      workspaceId: identity.workspaceId, invoiceId, snapshotHash: new URL(request.url).searchParams.get('snapshotHash'),
    });
    if (!input.success) return invalid();
    return NextResponse.json(await previewQuickBooksInvoiceExport(database(), identity, enabledPermissions, input.data), { headers: invoiceHeaders });
  });
}

export function POST(request: Request, { params }: RouteContext) {
  return invoiceRequest(request, async (identity, body) => {
    const { invoiceId } = await params;
    const input = quickBooksInvoiceExportCommandSchema.safeParse(bindInvoiceBody(body, identity.workspaceId, invoiceId));
    if (!input.success) return invalid();
    const { csv, filename } = await generateQuickBooksInvoiceExport(database(), identity, enabledPermissions, input.data);
    return new Response(csv, { headers: {
      ...invoiceHeaders, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"`,
      'X-Content-Type-Options': 'nosniff',
    } });
  }, true);
}
