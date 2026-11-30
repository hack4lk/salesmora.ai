import "server-only";
import {
  createStorageAdapter,
  isFeatureFlagEnabled,
  readPublicInvoice,
  readPublicInvoiceLogo,
  respondToPublicInvoice,
  InvoiceDraftConflictError,
} from "@salesmora/data";
import { invoiceCustomerDecisionRequestSchema, type PublicInvoiceRead } from "@salesmora/contracts";
import { NextResponse } from "next/server";
import { database } from "../workspaces/store";
import { configuredInvoiceSharingAvailable } from "./sharing-availability";
import { readInvoiceBody } from "./http";

export const publicInvoiceHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "X-Content-Type-Options": "nosniff",
};

const requesterKey = "invoice-public-local";

function publicStatus(state: "not-found" | "rate-limited" | "unavailable") {
  if (state === "not-found") return 404;
  if (state === "rate-limited") return 429;
  return 503;
}

export async function publicInvoiceSource(
  token: string,
): Promise<{ source: PublicInvoiceRead; status: number }> {
  if (!configuredInvoiceSharingAvailable()) {
    return { source: { state: "unavailable" }, status: 503 };
  }
  try {
    const result = await readPublicInvoice(
      database(),
      token,
      requesterKey,
      (trx, workspaceId) =>
        isFeatureFlagEnabled(trx, "invoice.sharing.enabled", workspaceId, trx),
    );
    if (result.state === "ready") return { source: result.value, status: 200 };
    const source = result.state === "rate-limited"
      ? { state: "error" as const }
      : { state: "unavailable" as const };
    return { source, status: publicStatus(result.state) };
  } catch {
    console.error("Public invoice read failed.");
    return { source: { state: "error" }, status: 500 };
  }
}

export async function publicInvoiceLogo(token: string) {
  if (!configuredInvoiceSharingAvailable()) return { state: "unavailable", status: 503 } as const;
  try {
    const result = await readPublicInvoiceLogo(
      database(),
      createStorageAdapter(),
      token,
      requesterKey,
      (trx, workspaceId) =>
        isFeatureFlagEnabled(trx, "invoice.sharing.enabled", workspaceId, trx),
    );
    return result.state === "ready"
      ? { state: "ready" as const, image: result.image, status: 200 }
      : { state: result.state, status: publicStatus(result.state) };
  } catch {
    console.error("Public invoice logo read failed.");
    return { state: "error", status: 500 } as const;
  }
}

export async function publicInvoiceDecision(request: Request, token: string) {
  const reply = (body: unknown, status: number) => NextResponse.json(body, {
    status, headers: { ...publicInvoiceHeaders, ...(status === 429 ? { "Retry-After": "60" } : {}) },
  });
  const baseURL = process.env.BETTER_AUTH_URL;
  if (!baseURL || request.headers.get("origin") !== new URL(baseURL).origin) {
    return reply({ error: "Invalid origin." }, 403);
  }
  if (!configuredInvoiceSharingAvailable()) return reply({ state: "unavailable" }, 503);
  try {
    const body = await readInvoiceBody(request, 16_000);
    if ("error" in body) return reply({ error: body.error }, body.status);
    const parsed = invoiceCustomerDecisionRequestSchema.safeParse(body.body);
    if (!parsed.success) return reply({ error: "Invalid customer response." }, 400);
    const result = await respondToPublicInvoice(database(), token, requesterKey, parsed.data,
      (trx, workspaceId) => isFeatureFlagEnabled(trx, "invoice.sharing.enabled", workspaceId, trx));
    return result.state === "ready"
      ? reply(result.value, 200)
      : reply({ state: "unavailable" }, publicStatus(result.state));
  } catch (error) {
    if (error instanceof InvoiceDraftConflictError) {
      return reply({ error: "A response is already recorded or the invoice changed. Reload before responding.", code: "conflict" }, 409);
    }
    console.error("Public invoice response failed.");
    return reply({ error: "The customer response could not be saved. Refresh and try again." }, 500);
  }
}
