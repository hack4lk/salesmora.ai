import { estimateEmailDestinationSchema, estimateEmailInputSchema, publicLinkTokenSchema, type EstimateEmailInput } from "@salesmora/contracts";
import { renderDocumentEmailHtml } from "./document-email";
import { changeOrderEmailData, estimateEmailData as copy } from "./estimate.data";
import type { EstimateChangeOrderEmail } from "../estimates/change-order-delivery";

export type { EstimateEmailInput } from "@salesmora/contracts";
export type { EstimateChangeOrderEmail } from "../estimates/change-order-delivery";

const { payment, ...documentCopy } = copy;

export function renderEstimateEmail(raw: EstimateEmailInput, logoSrc: string = copy.logoCid) {
  const input = estimateEmailInputSchema.parse(raw);
  const origin = new URL(input.baseURL);
  if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password) {
    throw new Error("Estimate email links require an HTTP or HTTPS app origin.");
  }
  const url = new URL(`/e/${input.token}`, origin.origin).href;
  const fields = [
    [copy.number, input.number], [copy.name, input.name],
    [copy.total, new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(input.totalCents / 100)],
    [copy.validUntil, new Intl.DateTimeFormat("en-US", { timeZone: "UTC", dateStyle: "long" })
      .format(new Date(`${input.validUntil}T12:00:00Z`))],
  ] as const;
  const greeting = copy.greeting(input.recipientName), introduction = copy.introduction(input.businessName);
  return {
    subject: input.subject, replyTo: input.replyTo,
    text: [
      input.businessName, copy.heading, greeting, introduction, ...fields.map(([label, value]) => `${label}: ${value}`),
      copy.action, url, copy.reply, copy.privacy, copy.boundary,
      ...(input.paymentLink ? [`${payment.action} - ${payment.link}: ${input.paymentLink}`] : []),
      `${copy.attribution} ${copy.learnMore}: ${copy.learnMoreURL}`,
    ].join("\n\n"),
    html: renderDocumentEmailHtml({
      ...documentCopy, subject: input.subject, logoSrc, url, greeting, introduction, fields,
      ...(input.paymentLink && { payment: { ...payment, url: input.paymentLink } }),
    }),
  };
}

export function renderEstimateChangeOrderEmail(mail: EstimateChangeOrderEmail, baseURL: string, logoSrc: string = copy.logoCid) {
  const origin = new URL(baseURL);
  if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password) {
    throw new Error("Change order links require an HTTP or HTTPS app origin.");
  }
  const destination = estimateEmailDestinationSchema.parse({ recipientEmail: mail.recipient, subject: mail.subject });
  const token = publicLinkTokenSchema.parse(mail.token);
  const url = new URL(`/e/change-order/${token}`, origin.origin).href;
  const replyTo = estimateEmailDestinationSchema.shape.recipientEmail.safeParse(mail.replyTo);
  const details = { ...documentCopy, ...changeOrderEmailData };
  const reply = replyTo.success ? details.replyToBusiness : details.reply;
  const greeting = details.greeting(mail.recipientName), introduction = details.introduction(mail.businessName);
  const fields = [[details.number, mail.number], [details.name, mail.title]] as const;
  return {
    subject: destination.subject, ...(replyTo.success && { replyTo: replyTo.data }),
    text: [mail.businessName, details.heading, greeting, introduction, ...fields.map(([label, value]) => `${label}: ${value}`),
      details.action, url, reply, details.privacy, details.boundary,
      `${details.attribution} ${details.learnMore}: ${details.learnMoreURL}`].join("\n\n"),
    html: renderDocumentEmailHtml({ ...details, subject: destination.subject, logoSrc, url, greeting, introduction, fields, reply }),
  };
}
