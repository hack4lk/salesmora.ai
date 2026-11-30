import { describe, expect, it } from "vitest";
import { invoiceEmailInputSchema } from "@salesmora/contracts";
import { invoiceEmailData as copy } from "./invoice.data";
import { renderInvoiceEmail } from "./invoice";

const input = {
  baseURL: "http://127.0.0.1:3000",
  token: "A".repeat(43),
  to: "jordan@example.test",
  subject: "Invoice INV-0001 from Fixture Business",
  businessName: "Fixture Business",
  recipientName: "Jordan Lee",
  number: "INV-0001",
  name: "Kitchen refresh",
  totalCents: 100000,
  dueDate: "2026-12-27",
};

describe("customer invoice email", () => {
  it("uses the frozen invoice summary and secure public link", () => {
    const email = renderInvoiceEmail(input);
    for (const body of [email.html, email.text]) {
      expect(body).toContain("INV-0001");
      expect(body).toContain("Kitchen refresh");
      expect(body).toContain("$1,000.00");
      expect(body).toContain("December 27, 2026");
      expect(body).toContain(`http://127.0.0.1:3000/i/${input.token}`);
      expect(body).toContain(copy.privacy);
      expect(body).not.toContain("/invoices/");
    }
    expect(email.html).toContain('src="cid:salesmora-logo"');
  });

  it("escapes customer-facing content", () => {
    const email = renderInvoiceEmail({
      ...input,
      businessName: "<script>Business</script>",
      recipientName: "<img src=x>",
    });
    expect(email.html).toContain("&lt;script&gt;Business&lt;/script&gt;");
    expect(email.html).toContain("&lt;img src=x&gt;");
    expect(email.html).not.toContain("<script>");
  });

  it("rejects unknown private fields", () => {
    expect(invoiceEmailInputSchema.safeParse({
      ...input,
      internalNotes: "PRIVATE_SENTINEL",
    }).success).toBe(false);
  });

  it.each([
    { token: "invalid" },
    { subject: "Invoice\r\nBcc: outsider@example.test" },
    { totalCents: -1 },
    { totalCents: 0.1 },
    { dueDate: "2026-02-30" },
    { baseURL: "javascript:alert(1)" },
    { baseURL: "http://user:password@localhost:3000" },
  ])("rejects malformed or unsafe email input %j", patch => {
    expect(() => renderInvoiceEmail({ ...input, ...patch })).toThrow();
  });
});
