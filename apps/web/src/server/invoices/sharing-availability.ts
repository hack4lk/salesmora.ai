import { invoiceSharingAvailable } from "@salesmora/domain";
import { invoiceEmailDeliveryAvailable } from "@salesmora/data/email/transport";

export function configuredInvoiceSharingAvailable(origin = process.env.BETTER_AUTH_URL) {
  return invoiceSharingAvailable(origin, {
    environment: process.env.RAILWAY_ENVIRONMENT_NAME,
    enabled: process.env.INVOICE_SHARING_ENABLED === "true",
  });
}

export function configuredInvoiceEmailDeliveryAvailable(origin = process.env.BETTER_AUTH_URL) {
  return invoiceEmailDeliveryAvailable(origin ?? "");
}
