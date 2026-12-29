import { invoiceEmailInputSchema, type InvoiceEmailInput } from "@salesmora/contracts";
import { renderDocumentEmailHtml } from "./document-email";
import { invoiceEmailData as copy } from "./invoice.data";

export type { InvoiceEmailInput } from "@salesmora/contracts";

export function renderInvoiceEmail(raw: InvoiceEmailInput, logoSrc: string = copy.logoCid) {
  const input = invoiceEmailInputSchema.parse(raw);
  const origin = new URL(input.baseURL);
  if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password ||
      origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("Invoice email links require an HTTP or HTTPS app origin.");
  }
  const url = new URL(`/i/${input.token}`, origin.origin).href;
  const fields = [
    [copy.number, input.number],
    [copy.name, input.name],
    [copy.total, new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
      .format(input.totalCents / 100)],
    [copy.dueDate, new Intl.DateTimeFormat("en-US", { timeZone: "UTC", dateStyle: "long" })
      .format(new Date(`${input.dueDate}T12:00:00Z`))],
  ] as const;
  const greeting = copy.greeting(input.recipientName);
  const introduction = copy.introduction(input.businessName);
  return {
    subject: input.subject,
    text: [
      input.businessName,
      copy.heading,
      greeting,
      introduction,
      ...fields.map(([label, value]) => `${label}: ${value}`),
      copy.action,
      url,
      copy.reply,
      copy.privacy,
      `${copy.attribution} ${copy.learnMore}: ${copy.learnMoreURL}`,
    ].join("\n\n"),
    html: renderDocumentEmailHtml({
      ...copy, subject: input.subject, logoSrc, url, greeting, introduction, fields,
    }),
  };
}
