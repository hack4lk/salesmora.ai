import "server-only";
import { NextResponse } from "next/server";
import {
  AuthorizationAccessError, InvoiceDraftCancelledError, InvoiceDraftConflictError, InvoiceDraftContextError, InvoiceDraftValidationError,
  InvoiceIssuanceCancelledError,
} from "@salesmora/data";
import { getSession } from "../auth/session";
import { isWorkspaceSuspended, workspaceSuspendedResponse } from "../http/suspension";
import { findWorkspaceRecord } from "../workspaces/store";

export const invoiceHeaders = { "Cache-Control": "private, no-store", Vary: "Cookie" };
type Identity = { userId: string; workspaceId: string };
const maxBodyBytes = 1_000_000;

export async function readInvoiceBody(request: Request, limit = maxBodyBytes): Promise<
  { error: string; status: number } | { body: unknown }
> {
  if (!request.body) return { error: "Invalid invoice request.", status: 400 } as const;
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return { error: "Invoice details are too large.", status: 413 } as const;
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const body: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return { body } as const;
  } catch {
    return { error: "Invalid invoice request.", status: 400 } as const;
  }
}

export function bindInvoiceBody(body: unknown, workspaceId: string, invoiceId?: string): unknown {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  if ("workspaceId" in body && body.workspaceId !== workspaceId) return null;
  if (invoiceId && "invoiceId" in body && body.invoiceId !== invoiceId) return null;
  return { ...body, workspaceId, ...(invoiceId ? { invoiceId } : {}) };
}

export function bindInvoiceActorBody(body: unknown, identity: Identity): unknown {
  if (!body || typeof body !== "object" || Array.isArray(body) || !("actorId" in body) ||
      body.actorId !== identity.userId) return null;
  const input = Object.fromEntries(Object.entries(body).filter(([name]) => name !== "actorId"));
  return bindInvoiceBody(input, identity.workspaceId);
}

export async function invoiceRequest(request: Request, run: (identity: Identity, body: unknown) => Promise<Response>, write = false) {
  if (write && (!process.env.BETTER_AUTH_URL || request.headers.get("origin") !== new URL(process.env.BETTER_AUTH_URL).origin)) {
    return NextResponse.json({ error: "Invalid origin." }, { status: 403, headers: invoiceHeaders });
  }
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in to access invoices." }, { status: 401, headers: invoiceHeaders });
  const workspace = await findWorkspaceRecord(session.user.id);
  if (!workspace) return NextResponse.json({ error: "This workspace is unavailable." }, { status: 404, headers: invoiceHeaders });
  if (workspace.suspendedAt) return workspaceSuspendedResponse();
  const requestedWorkspaces = new URL(request.url).searchParams.getAll("workspace");
  if (requestedWorkspaces.some(id => id !== workspace.id)) {
    return NextResponse.json({ error: "The workspace does not match your default workspace." }, { status: 400, headers: invoiceHeaders });
  }
  let body: unknown;
  if (write) {
    const parsed = await readInvoiceBody(request);
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: parsed.status, headers: invoiceHeaders });
    body = parsed.body;
  }
  try {
    return await run({ userId: session.user.id, workspaceId: workspace.id }, body);
  } catch (error) {
    if (isWorkspaceSuspended(error)) return workspaceSuspendedResponse();
    if (error instanceof AuthorizationAccessError) return NextResponse.json({ error: "This invoice or workspace is unavailable." }, { status: 404, headers: invoiceHeaders });
    if (error instanceof InvoiceDraftCancelledError) return NextResponse.json({ error: error.message, code: "cancelled" }, { status: 409, headers: invoiceHeaders });
    if (error instanceof InvoiceIssuanceCancelledError) return NextResponse.json({ error: error.message, code: "cancelled" }, { status: 409, headers: invoiceHeaders });
    if (error instanceof InvoiceDraftConflictError) return NextResponse.json({ error: error.message, code: "conflict" }, { status: 409, headers: invoiceHeaders });
    if (error instanceof InvoiceDraftContextError) return NextResponse.json({ error: error.message, code: "stale_context" }, { status: 409, headers: invoiceHeaders });
    if (error instanceof InvoiceDraftValidationError) return NextResponse.json({ error: error.message, code: "validation" }, { status: 422, headers: invoiceHeaders });
    throw error;
  }
}
