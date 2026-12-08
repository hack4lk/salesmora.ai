import { startConfiguredGmailCapture } from './gmail-runtime.js';
import { startCapturePublications } from "./capture-publication.js";
import { startJobEmails } from "./job-emails.js";
import { startWorkflowReminders } from "./workflow-reminders.js";
import { startDeadlineReminders } from "./deadline-reminders.js";
import { startVisitEmails } from "./visit-emails.js";
import { startEstimateEmails } from "./estimate-emails.js";
import { startInvoiceEmails } from "./invoice-emails.js";
import { invoiceEmailDeliveryAvailable, localInvoiceEmailDeliveryAvailable } from "@salesmora/data/email/transport";
import { startEstimateExpiry } from "./estimate-expiry.js";
import { startEstimateNotificationEmails } from "./estimate-notification-emails.js";
import { startAssignmentEmails } from "./assignment-emails.js";
import { startSuspensionNotices } from "./suspension-notices.js";
import { startOwnershipNotices } from "./ownership-notices.js";
import { startPlanOverrideExpiry } from "./plan-override-expiry.js";
import { startAccountDeletion } from "./account-deletion.js";
import { startBillingReconciliation } from "./billing.js";
import { startFileProcessing } from "./file-processing-queue.js";
import { startAdminWorkspaceExports } from "./admin-workspace-exports.js";
import { loadCorpus } from "@salesmora/data/knowledge-ingestion";
import { Worker } from "bullmq";
import {
  assertRuntimeDatabaseRole,
  createDatabase,
  createOpenAIEmbedder,
  embeddingSpace,
  ingestArticle,
  initializeProposalStorage,
  createAIUsageRecorder,
} from "@salesmora/data";
import { workerConfiguration } from "./config.js";
import { startChatRetention } from "./retention.js";
import { startSlackDeliveries } from "./slack-deliveries.js";
import { startSquareInvoiceCheckout } from "./square-invoice-checkout.js";
import { startConstantContactEnrollments } from "./constant-contact-enrollments.js";
import { startMailchimpEnrollments } from "./mailchimp-enrollments.js";
import { startLegalNoticeEmails } from "./legal-notice-emails.js";
import { startLegalChangeActivation } from "./legal-change-activation.js";

async function main() {
  const config = workerConfiguration();
  const db = createDatabase(config.databaseURL);
  let stopGmail: (() => Promise<void>) | undefined;
  let knowledge: Worker | undefined;
  let stopCapturePublications: (() => Promise<void>) | undefined;
  let stopJobEmails: (() => Promise<void>) | undefined;
  let stopWorkflowReminders: (() => Promise<void>) | undefined;
  let stopDeadlines: (() => Promise<void>) | undefined;
  let stopVisits: (() => Promise<void>) | undefined;
  let stopEstimates: (() => Promise<void>) | undefined;
  let stopInvoiceEmails: (() => Promise<void>) | undefined;
  let stopEstimateExpiry: (() => Promise<void>) | undefined;
  let stopEstimateNotifications: (() => Promise<void>) | undefined;
  let stopAssignment: (() => Promise<void>) | undefined;
  let stopSuspensionNotices: (() => Promise<void>) | undefined;
  let stopOwnershipNotices: (() => Promise<void>) | undefined;
  let stopPlanOverrideExpiry: (() => Promise<void>) | undefined;
  let stopDeletion: (() => Promise<void>) | undefined;
  let stopBilling: (() => Promise<void>) | undefined;
  let stopRetention: (() => Promise<void>) | undefined;
  let stopFileProcessing: (() => Promise<void>) | undefined;
  let stopAdminWorkspaceExports: (() => Promise<void>) | undefined;
  let stopSlack: (() => Promise<void>) | undefined;
  let stopSquareCheckout: (() => Promise<void>) | undefined;
  let stopConstantContact: (() => Promise<void>) | undefined;
  let stopMailchimp: (() => Promise<void>) | undefined;
  let stopLegalNoticeEmails: (() => Promise<void>) | undefined;
  let stopLegalChangeActivation: (() => Promise<void>) | undefined;
  async function close() {
    // All resources are attempted even when one close fails.
    const results = await Promise.allSettled([
      stopGmail?.(),
      stopCapturePublications?.(),
      stopJobEmails?.(),
      stopWorkflowReminders?.(),
      stopDeadlines?.(),
      stopEstimateExpiry?.(),
      stopEstimateNotifications?.(),
      stopEstimates?.(),
      stopInvoiceEmails?.(),
      stopVisits?.(),
      stopAssignment?.(),
      stopSuspensionNotices?.(),
      stopOwnershipNotices?.(),
      stopPlanOverrideExpiry?.(),
      stopDeletion?.(),
      stopRetention?.(),
      stopBilling?.(),
      stopFileProcessing?.(),
      stopAdminWorkspaceExports?.(),
      stopSlack?.(),
      stopMailchimp?.(),
      stopLegalNoticeEmails?.(),
      stopLegalChangeActivation?.(),
      stopConstantContact?.(),
      stopSquareCheckout?.(),
      knowledge?.close(),
    ]);
    await db.destroy();
    if (results.some((result) => result.status === "rejected"))
      throw Error("Worker shutdown incomplete");
  }
  try {
    await db.raw("SELECT 1");
    await assertRuntimeDatabaseRole(db, "Worker");
    if (config.tasks === "invoice") {
      const origin = process.env.BETTER_AUTH_URL ?? "";
      if (!localInvoiceEmailDeliveryAvailable(origin) || !invoiceEmailDeliveryAvailable(origin)) {
        throw Error("Local invoice delivery is not configured");
      }
      stopInvoiceEmails = await startInvoiceEmails(db);
    } else if (config.tasks === "gmail") {
      await initializeProposalStorage(db);
      stopGmail = await startConfiguredGmailCapture(db);
    } else {
      await initializeProposalStorage(db);
      for (const table of [
        "chatThreads",
        "chatTurns",
        "aiUsageCalls",
        "files",
      ]) {
        if (!(await db.schema.hasTable(table)))
          throw Error("Apply database migrations before starting the worker");
      }
      stopCapturePublications = await startCapturePublications(db);
      if (config.tasks !== "retention") {
        const embedder = createOpenAIEmbedder(
          process.env.OPENAI_API_KEY,
          undefined,
          { recorder: createAIUsageRecorder(db), phase: "corpus_embedding" },
        );
        knowledge = new Worker(
          config.queueName,
          async (job) => {
            try {
              if (job.name !== "embed-help") return { status: "superseded" };
              const articles = await loadCorpus();
              const article = articles.find(
                (item) =>
                  item.slug === job.data?.slug &&
                  item.version === job.data?.version,
              );
              if (
                !article ||
                job.data.model !== embeddingSpace.model ||
                job.data.dimensions !== embeddingSpace.dimensions
              )
                return { status: "superseded" };
              return await ingestArticle(db, article, embedder);
            } catch {
              throw Error("Knowledge ingestion failed");
            }
          },
          {
            connection: { ...config.connection, maxRetriesPerRequest: null },
            concurrency: 1,
          },
        );
        knowledge.on("error", () =>
          console.error(
            JSON.stringify({ event: "worker.queue_error", task: "knowledge" }),
          ),
        );
        knowledge.on("failed", () =>
          console.error(
            JSON.stringify({ event: "worker.job_failed", task: "knowledge" }),
          ),
        );
        await knowledge.waitUntilReady();
      }
      stopRetention = await startChatRetention(db, config);
      stopAssignment = await startAssignmentEmails(db);
      stopSuspensionNotices = await startSuspensionNotices(db);
      stopOwnershipNotices = await startOwnershipNotices(db);
      stopPlanOverrideExpiry = await startPlanOverrideExpiry(db);
      stopVisits = await startVisitEmails(db);
      stopWorkflowReminders = await startWorkflowReminders(db, config);
      stopDeadlines = await startDeadlineReminders(db);
      stopJobEmails = await startJobEmails(db);
      stopEstimates = await startEstimateEmails(db);
      stopInvoiceEmails = await startInvoiceEmails(db);
      stopEstimateExpiry = await startEstimateExpiry(db);
      stopEstimateNotifications = await startEstimateNotificationEmails(db);
      stopDeletion = await startAccountDeletion(db);
      stopBilling = await startBillingReconciliation(db);
      stopFileProcessing = await startFileProcessing(db);
      stopSquareCheckout = await startSquareInvoiceCheckout(db);
      stopMailchimp = await startMailchimpEnrollments(db);
      stopConstantContact = await startConstantContactEnrollments(db);
      stopLegalNoticeEmails = await startLegalNoticeEmails(db);
      stopLegalChangeActivation = await startLegalChangeActivation(db);
      if (config.tasks !== "retention") {
        stopAdminWorkspaceExports = await startAdminWorkspaceExports(db);
        stopSlack = await startSlackDeliveries(db);
      }
    }
    console.log(
      JSON.stringify({
        event: "worker.ready",
        tasks: config.tasks,
        captureSchedulerConfigured: process.env.CAPTURE_SCHEDULER_ENABLED === 'true',
        queue: config.queueName,
      }),
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    await close();
    throw Error(`Worker startup failed: ${message}`);
  }
  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    // A supervisor can restart after a bounded shutdown; BullMQ recovers stalled jobs.
    const deadline = setTimeout(() => {
      console.error(JSON.stringify({ event: "worker.shutdown_timeout" }));
      process.exit(1);
    }, 30_000);
    deadline.unref();
    try {
      await close();
      console.log(JSON.stringify({ event: "worker.stopped" }));
    } catch {
      process.exitCode = 1;
      console.error(JSON.stringify({ event: "worker.shutdown_failed" }));
    } finally {
      clearTimeout(deadline);
    }
  }
  process.on("SIGINT", () => void stop());
  process.on("SIGTERM", () => void stop());
}
const startupDeadline = setTimeout(() => {
  console.error(JSON.stringify({ event: "worker.startup_timeout" }));
  process.exit(1);
}, 30_000);
void main()
  .catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(
      JSON.stringify({ event: "worker.startup_failed", error: message }),
    );
    process.exitCode = 1;
  })
  .finally(() => clearTimeout(startupDeadline));
