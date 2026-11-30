import { readFile } from "node:fs/promises";
import { processInvoiceEmails, type Knex } from "@salesmora/data";
import { renderInvoiceEmail } from "@salesmora/data/email/invoice";
import { invoiceEmailDeliveryAvailable, sendInvoiceEmail } from "@salesmora/data/email/transport";

export async function startInvoiceEmails(db: Knex) {
  const baseURL = process.env.BETTER_AUTH_URL ?? "";
  if (!invoiceEmailDeliveryAvailable(baseURL)) {
    console.log(JSON.stringify({ event: "worker.invoice_delivery_disabled", reason: "not-configured" }));
    return async () => {};
  }
  if (!process.env.FILE_MASTER_KEY || Buffer.from(process.env.FILE_MASTER_KEY, "base64").length !== 32) {
    throw new Error("Configure the existing file-encryption key before starting invoice delivery.");
  }
  if (!await db.schema.hasColumn("invoiceDeliveries", "failureCode") ||
      !await db.schema.hasColumn("invoicePublicLinks", "encryptedToken")) {
    throw new Error("Apply invoice delivery migrations before starting the worker.");
  }
  const logo = await readFile(new URL("../../../packages/data/src/email/salesmora-email-logo.png", import.meta.url));
  let stopped = false, running: Promise<void> | undefined;
  function tick() {
    if (stopped || running) return;
    running = processInvoiceEmails(db, ["invoices.read", "invoices.send"], async mail => {
      const { id, queuedAt, replyTo, ...input } = mail;
      const rendered = renderInvoiceEmail(input);
      return sendInvoiceEmail({
        to: mail.to,
        ...rendered,
        ...(replyTo ? { replyTo } : {}),
        idempotencyKey: `invoice-delivery-${id}`,
        attachments: [{
          filename: "salesmora-logo.png",
          content: logo,
          contentType: "image/png",
          cid: "salesmora-logo",
          contentDisposition: "inline",
        }],
      }, baseURL, queuedAt);
    }).then(result => {
      if (result.sent || result.retryPending || result.failed) {
        console.log(JSON.stringify({ event: "worker.invoice_delivery_status", ...result }));
      }
    }).catch(() => {
      console.error(JSON.stringify({ event: "worker.invoice_delivery_error" }));
    }).finally(() => { running = undefined; });
  }
  const timer = setInterval(tick, 5000);
  console.log(JSON.stringify({ event: "worker.invoice_delivery_started", intervalMs: 5000 }));
  tick();
  return async () => { stopped = true; clearInterval(timer); await running; };
}
