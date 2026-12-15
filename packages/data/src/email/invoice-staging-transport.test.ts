import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const smtp = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock("nodemailer", () => ({ default: { createTransport: () => smtp } }));
import { invoiceEmailDeliveryAvailable, sendInvoiceEmail } from "./transport";

const mail = {
  to: "fixture@example.test",
  subject: "Fixture invoice",
  text: "Fictional invoice",
  html: "<p>Fixture</p>",
  replyTo: "business@example.test",
  idempotencyKey: "invoice-delivery-12345678-1234-1234-1234-123456789abc",
  attachments: [{
    filename: "logo.png",
    content: Buffer.from("fixture"),
    contentType: "image/png",
    cid: "salesmora-logo",
    contentDisposition: "inline" as const,
  }],
};
const fetcher = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T12:00:00Z"));
  vi.stubEnv("RAILWAY_ENVIRONMENT_NAME", "staging");
  vi.stubEnv("INVOICE_SHARING_ENABLED", "true");
  vi.stubEnv("INVOICE_EMAIL_ENABLED", "true");
  vi.stubEnv("EMAIL_PROVIDER", "resend");
  vi.stubEnv("EMAIL_FROM", "SalesMora Staging <no-reply@example.test>");
  vi.stubEnv("RESEND_API_KEY", "fictional-key");
  vi.stubGlobal("fetch", fetcher);
  fetcher.mockResolvedValue(new Response(JSON.stringify({ id: "fictional-receipt" })));
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe.each(["staging", "production"])("%s invoice delivery", environment => {
  const origin = environment === "production" ? "https://salesmora.example.test" : "https://staging.example.test";
  beforeEach(() => vi.stubEnv("RAILWAY_ENVIRONMENT_NAME", environment));
  it("uses the configured HTTPS transport, stable key, reply-to and inline logo", async () => {
    expect(invoiceEmailDeliveryAvailable(origin)).toBe(true);
    expect(await sendInvoiceEmail(mail, origin, new Date())).toEqual({
      providerMessageId: "fictional-receipt",
    });
    const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(options.headers).toMatchObject({ "Idempotency-Key": mail.idempotencyKey });
    expect(JSON.parse(options.body)).toMatchObject({
      to: [mail.to],
      reply_to: mail.replyTo,
      attachments: [{
        filename: "logo.png",
        content_id: "salesmora-logo",
        content: Buffer.from("fixture").toString("base64"),
      }],
    });
    expect(smtp.sendMail).not.toHaveBeenCalled();
  });

  it.each(["preview", "development", ""])(
    "refuses external delivery outside supported deployments (%s)",
    async environment => {
      vi.stubEnv("RAILWAY_ENVIRONMENT_NAME", environment);
      expect(invoiceEmailDeliveryAvailable(origin)).toBe(false);
      await expect(sendInvoiceEmail(mail, origin, new Date())).rejects.toThrow("not configured");
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  it.each(["INVOICE_SHARING_ENABLED", "INVOICE_EMAIL_ENABLED", "RESEND_API_KEY", "EMAIL_FROM"])(
    "fails closed without %s",
    async key => {
      vi.stubEnv(key, "");
      expect(invoiceEmailDeliveryAvailable(origin)).toBe(false);
      await expect(sendInvoiceEmail(mail, origin, new Date())).rejects.toThrow("not configured");
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  it.each(["invalid", "2026-10-28T12:00:01Z", "2026-10-27T13:00:00Z"])(
    "refuses invalid or stale delivery times (%s)",
    async queuedAt => {
      await expect(sendInvoiceEmail(mail, origin, queuedAt)).rejects.toThrow("window expired");
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  it("requires a stable delivery ID and masks provider failures", async () => {
    await expect(sendInvoiceEmail({ ...mail, idempotencyKey: "unstable" }, origin, new Date()))
      .rejects.toThrow("stable delivery key");
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockRejectedValue(new Error("PRIVATE provider recipient and credential"));
    await expect(sendInvoiceEmail(mail, origin, new Date()))
      .rejects.toThrow("Email delivery is temporarily unavailable.");
  });
});
