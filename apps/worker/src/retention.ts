import { Queue, Worker } from "bullmq";
import { cleanupExpiredChat, type Knex } from "@salesmora/data";
import type { WorkerConfiguration } from "./config.js";

/** Shared local/production lifecycle with environment-specific durable scheduling. */
export async function startChatRetention(
  db: Knex,
  config: WorkerConfiguration,
) {
  const name = `${config.queueName}-chat-retention`;
  const connection = { ...config.connection, maxRetriesPerRequest: null };
  const queue = new Queue(name, { connection });
  queue.on("error", () =>
    console.error(
      JSON.stringify({ event: "worker.queue_error", task: "retention" }),
    ),
  );
  const worker = new Worker(
    name,
    async (job) => {
      if (job.name === "expire-legal-evidence") {
        try {
          let deletedAccounts = 0;
          let backlogPossible = false;
          for (let batch = 0; batch < 10; batch++) {
            const result = await db.raw<{ rows: { deleted: number }[] }>(
              'SELECT public.purge_expired_legal_evidence() AS deleted',
            );
            const deleted = result.rows[0].deleted;
            deletedAccounts += deleted;
            backlogPossible = batch === 9 && deleted === 100;
            if (deleted < 100) break;
          }
          console.log(JSON.stringify({ event: "worker.legal_retention_completed", deletedAccounts, backlogPossible }));
          return { deletedAccounts };
        } catch {
          throw Error("Legal evidence retention failed");
        }
      }
      if (job.name !== "expire-chat")
        throw Error("Unknown chat maintenance job");
      // Bound each run to 1,000 threads. A backlog drains on subsequent daily runs.
      try {
        let deletedThreads = 0;
        let backlogPossible = false;
        for (let batch = 0; batch < 10; batch++) {
          const result = await cleanupExpiredChat(db);
          deletedThreads += result.deletedThreads;
          backlogPossible = batch === 9 && result.scannedThreads === 100;
          if (result.scannedThreads < 100 || result.deletedThreads === 0) break;
        }
        console.log(
          JSON.stringify({
            event: "worker.retention_completed",
            deletedThreads,
            backlogPossible,
          }),
        );
        return { deletedThreads };
      } catch {
        throw Error("Chat retention failed");
      }
    },
    { connection, concurrency: 1 },
  );
  worker.on("error", () =>
    console.error(
      JSON.stringify({ event: "worker.queue_error", task: "retention" }),
    ),
  );
  worker.on("failed", (job) =>
    console.error(
      JSON.stringify({ event: "worker.job_failed", task: job?.name === "expire-legal-evidence" ? "legal-retention" : "retention" }),
    ),
  );
  try {
    await worker.waitUntilReady();
    await queue.upsertJobScheduler(
      "daily-chat-retention",
      { pattern: "0 3 * * *", tz: "UTC" },
      {
        name: "expire-chat",
        data: {},
        opts: {
          attempts: 3,
          backoff: { type: "exponential", delay: 60_000 },
          removeOnComplete: 10,
          removeOnFail: 10,
        },
      },
    );
    await queue.upsertJobScheduler(
      "daily-legal-evidence-retention",
      { pattern: "0 4 * * *", tz: "UTC" },
      {
        name: "expire-legal-evidence",
        data: {},
        opts: {
          attempts: 3,
          backoff: { type: "exponential", delay: 60_000 },
          removeOnComplete: 10,
          removeOnFail: 10,
        },
      },
    );
  } catch (error) {
    await Promise.allSettled([worker.close(), queue.close()]);
    throw error;
  }
  return async () => {
    const results = await Promise.allSettled([worker.close(), queue.close()]);
    if (results.some((result) => result.status === "rejected"))
      throw Error("Retention shutdown incomplete");
  };
}
