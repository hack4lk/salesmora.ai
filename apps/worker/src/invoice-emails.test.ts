import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Knex } from "@salesmora/data";

const mocks = vi.hoisted(() => ({
  process: vi.fn(),
  available: vi.fn(),
  send: vi.fn(),
  render: vi.fn(),
  readFile: vi.fn(),
}));
vi.mock("@salesmora/data", () => ({ processInvoiceEmails: mocks.process }));
vi.mock("@salesmora/data/email/transport", () => ({
  invoiceEmailDeliveryAvailable: mocks.available,
  sendInvoiceEmail: mocks.send,
}));
vi.mock("@salesmora/data/email/invoice", () => ({ renderInvoiceEmail: mocks.render }));
vi.mock("node:fs/promises", () => ({ readFile: mocks.readFile }));

import { startInvoiceEmails } from "./invoice-emails";

const hasColumn = vi.fn();
const db = {} as Knex;
Object.assign(db, { schema: { hasColumn } });

describe("invoice email worker", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("BETTER_AUTH_URL", "http://127.0.0.1:3000");
    vi.stubEnv("FILE_MASTER_KEY", Buffer.alloc(32, 1).toString("base64"));
    mocks.available.mockReturnValue(true);
    hasColumn.mockResolvedValue(true);
    mocks.readFile.mockResolvedValue(Buffer.from("fixture logo"));
    mocks.process.mockResolvedValue({ sent: 0, failed: 0, retryPending: 0 });
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it("does not start while invoice email delivery is disabled", async () => {
    mocks.available.mockReturnValue(false);
    await (await startInvoiceEmails(db))();
    expect(hasColumn).not.toHaveBeenCalled();
    expect(mocks.process).not.toHaveBeenCalled();
  });

  it("requires the invoice link and delivery migrations", async () => {
    hasColumn.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(startInvoiceEmails(db)).rejects.toThrow("migrations");
    expect(mocks.process).not.toHaveBeenCalled();
  });

  it("sends a rendered invoice with a stable idempotency key and inline logo", async () => {
    const queuedAt = new Date().toISOString();
    const mail = {
      id: "12345678-1234-1234-1234-123456789abc",
      queuedAt,
      baseURL: "http://127.0.0.1:3000",
      token: "A".repeat(43),
      to: "fixture@example.test",
      subject: "Invoice INV-0001 from Fixture",
      businessName: "Fixture business",
      recipientName: "Customer",
      number: "INV-0001",
      name: "Repair",
      totalCents: 10000,
      dueDate: "2026-12-01",
      replyTo: "billing@example.test",
    };
    mocks.render.mockReturnValue({ subject: mail.subject, text: "Fixture", html: "<p>Fixture</p>" });
    mocks.process.mockImplementationOnce(async (_db, _permissions, send) => {
      await send(mail);
      return { sent: 1, failed: 0, retryPending: 0 };
    });
    mocks.send.mockResolvedValue({ providerMessageId: "fixture-receipt" });
    const stop = await startInvoiceEmails(db);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.render).toHaveBeenCalledWith({
      baseURL: mail.baseURL,
      token: mail.token,
      to: mail.to,
      subject: mail.subject,
      businessName: mail.businessName,
      recipientName: mail.recipientName,
      number: mail.number,
      name: mail.name,
      totalCents: mail.totalCents,
      dueDate: mail.dueDate,
    });
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({
      to: mail.to,
      replyTo: mail.replyTo,
      idempotencyKey: `invoice-delivery-${mail.id}`,
      attachments: [expect.objectContaining({ cid: "salesmora-logo", contentDisposition: "inline" })],
    }), mail.baseURL, queuedAt);
    await stop();
  });

  it("requires the existing file-encryption key before processing", async () => {
    vi.stubEnv("FILE_MASTER_KEY", "");
    await expect(startInvoiceEmails(db)).rejects.toThrow("file-encryption key");
    expect(mocks.process).not.toHaveBeenCalled();
  });

  it("runs immediately and periodically without overlap or incomplete shutdown", async () => {
    let complete!: (value: { sent: number; failed: number; retryPending: number }) => void;
    mocks.process.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    const stop = await startInvoiceEmails(db);
    expect(mocks.process).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(mocks.process).toHaveBeenCalledOnce();
    let stopped = false;
    const stopping = stop().then(() => { stopped = true; });
    await Promise.resolve();
    expect(stopped).toBe(false);
    complete({ sent: 1, failed: 0, retryPending: 0 });
    await stopping;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.process).toHaveBeenCalledOnce();
  });

  it("logs safe metadata and continues after an unexpected failure", async () => {
    mocks.process.mockRejectedValueOnce(new Error("PRIVATE recipient and provider data"));
    const stop = await startInvoiceEmails(db);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(console.error).toHaveBeenCalledWith('{"event":"worker.invoice_delivery_error"}');
    expect(mocks.process).toHaveBeenCalledTimes(2);
    await stop();
  });
});
