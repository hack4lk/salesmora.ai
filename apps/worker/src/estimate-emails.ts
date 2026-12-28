import { readFile } from "node:fs/promises";
import { processEstimateChangeOrderEmails, processEstimateEmails, type Knex } from "@salesmora/data";
import { renderEstimateChangeOrderEmail, renderEstimateEmail } from "@salesmora/data/email/estimate";
import { estimateEmailDeliveryAvailable, sendEstimateEmail } from "@salesmora/data/email/transport";

export async function startEstimateEmails(db: Knex) {
  const baseURL = process.env.BETTER_AUTH_URL ?? "";
  if (!estimateEmailDeliveryAvailable(baseURL)) {
    console.log(JSON.stringify({ event: "worker.estimate_delivery_disabled", reason: "not-configured" }));
    return async () => {};
  }
  if (!process.env.FILE_MASTER_KEY || Buffer.from(process.env.FILE_MASTER_KEY, "base64").length !== 32) {
    throw new Error("Configure the existing file-encryption key before starting estimate delivery.");
  }
  if (!await db.schema.hasColumn("estimate_deliveries", "failureCode") ||
      !await db.schema.hasColumn("estimate_change_order_deliveries", "attemptCount")) {
    throw new Error("Apply estimate delivery migrations before starting the worker.");
  }
  const logo = await readFile(new URL("../../../packages/data/src/email/salesmora-email-logo.png", import.meta.url));
  const attachments = [{
    filename: "salesmora-logo.png", content: logo, contentType: "image/png",
    cid: "salesmora-logo", contentDisposition: "inline" as const,
  }];
  let stopped = false, running: Promise<void> | undefined;
  function tick() {
    if (stopped || running) return;
    const estimates = processEstimateEmails(db, ["estimates.read", "estimates.send"], async mail =>
      sendEstimateEmail({
        to: mail.to, ...renderEstimateEmail({ ...mail, baseURL }),
        idempotencyKey: `estimate-delivery-${mail.id}`,
        attachments,
      }, baseURL, mail.queuedAt),
    ).then(result => {
      if (result.sent || result.retryPending || result.failed) {
        console.log(JSON.stringify({ event: "worker.estimate_delivery_status", ...result }));
      }
    }).catch(() => {
      console.error(JSON.stringify({ event: "worker.estimate_delivery_error" }));
    });
    const changes = processEstimateChangeOrderEmails(db, mail => sendEstimateEmail({
      to: mail.recipient, ...renderEstimateChangeOrderEmail(mail, baseURL), idempotencyKey: `change-order-delivery-${mail.orderId}`,
      attachments,
    }, baseURL, mail.queuedAt)).then(result => {
      if (result.sent || result.retryPending || result.failed) {
        console.log(JSON.stringify({ event: "worker.change_order_delivery_status", ...result }));
      }
    }).catch(() => {
      console.error(JSON.stringify({ event: "worker.change_order_delivery_error" }));
    });
    running = Promise.all([estimates, changes]).then(() => {}).finally(() => { running = undefined; });
  }
  const timer = setInterval(tick, 5000);
  console.log(JSON.stringify({ event: "worker.estimate_delivery_started", intervalMs: 5000 }));
  tick();
  return async () => { stopped = true; clearInterval(timer); await running; };
}
