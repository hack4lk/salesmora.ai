import { publicInvoiceReadSchema } from "@salesmora/contracts";
import { ApiRequestError, apiRequest } from "../../api/api-request";
import type { PublicInvoiceLoader } from "./public-invoice-page";

function parsePublicInvoice(raw: unknown) {
  const source = publicInvoiceReadSchema.parse(raw);
  return source.state === "ready"
    ? { ...source, paper: { state: "issued" as const, ...source.paper } }
    : source;
}

export const loadPublicInvoice: PublicInvoiceLoader = async (token, signal) => {
  try {
    return await apiRequest(`/api/public/invoices/${encodeURIComponent(token)}`, {
      signal,
      parse: parsePublicInvoice,
      failureMessage: "This invoice is unavailable.",
    });
  } catch (error) {
    if (error instanceof ApiRequestError && [404, 410, 503].includes(error.status)) {
      return { state: "unavailable" };
    }
    if (error instanceof ApiRequestError && error.status === 429) {
      return { state: "error" };
    }
    throw error;
  }
};
