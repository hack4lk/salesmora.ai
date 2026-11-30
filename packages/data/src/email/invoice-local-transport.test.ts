import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const smtp = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock("nodemailer", () => ({ default: { createTransport: () => smtp } }));
import { sendInvoiceEmail, sendLocalInvoiceEmail } from "./transport";

const origin = "http://127.0.0.1:3000";
const id = "invoice-delivery-12345678-1234-1234-1234-123456789abc";
const messageId = `${id}@salesmora.test`;
const mail = {
  to: "fixture@example.test",
  subject: "Fixture invoice",
  text: "Fictional invoice",
  html: "<p>Fixture</p>",
  idempotencyKey: id,
};
const lookup = vi.fn();

beforeEach(() => {
  vi.stubEnv("EMAIL_PROVIDER", "mailpit");
  vi.stubEnv("INVOICE_EMAIL_ENABLED", "true");
  vi.stubGlobal("fetch", lookup);
  lookup.mockResolvedValue(new Response(JSON.stringify({ messages_count: 0, messages: [] })));
  smtp.sendMail.mockResolvedValue({ messageId: `<${messageId}>` });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("local invoice email transport", () => {
  it("recovers a prior Mailpit acceptance with the stable invoice message ID", async () => {
    expect(await sendInvoiceEmail(mail, origin, new Date())).toEqual({
      providerMessageId: `<${messageId}>`,
    });
    expect(lookup.mock.calls[0][0].searchParams.get("query")).toBe(`message-id:${messageId}`);
    expect(smtp.sendMail).toHaveBeenCalledWith(expect.objectContaining({
      messageId: `<${messageId}>`,
      to: mail.to,
    }));

    lookup.mockResolvedValue(new Response(JSON.stringify({
      messages_count: 1,
      messages: [{ MessageID: `<${messageId}>` }],
    })));
    expect(await sendLocalInvoiceEmail(mail, origin)).toEqual({
      providerMessageId: `<${messageId}>`,
    });
    expect(smtp.sendMail).toHaveBeenCalledOnce();
  });

  it("fails closed on malformed Mailpit lookup results", async () => {
    lookup.mockResolvedValue(new Response(JSON.stringify({
      messages_count: 1,
      messages: [],
    })));
    await expect(sendLocalInvoiceEmail(mail, origin))
      .rejects.toThrow("Local invoice email delivery is temporarily unavailable.");
    expect(smtp.sendMail).not.toHaveBeenCalled();
  });
});
