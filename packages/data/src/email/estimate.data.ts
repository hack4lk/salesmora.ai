export const estimateEmailData = {
  heading: "Your estimate is ready",
  greeting: (name: string) => `Hello ${name},`,
  introduction: (business: string) => `${business} has prepared the estimate below for your review.`,
  number: "Estimate", name: "Description", total: "Estimate total", validUntil: "Valid through",
  action: "View estimate", reply: "Reply to this email if you have questions.",
  privacy: "Anyone holding this link can view the estimate until it expires or is revoked. Keep it private.",
  boundary: "Viewing this estimate does not accept it.",
  fallback: "If the button does not work, copy and paste this link into your browser:",
  attribution: "This estimate was created in SalesMora.ai.",
  learnMore: "Learn more",
  learnMoreURL: "https://salesmora.ai",
  payment: {
    action: "Pay Now",
    link: "Payment link",
  },
  logoCid: "cid:salesmora-logo",
  stories: {
    title: "Estimate email", replyToLabel: "Reply-to", frame: "Estimate email preview",
    notice: "Fictional preview only. No email is sent.",
    subject: "Estimate EST-2048 from Harbor Home Services",
    businessName: "Harbor Home Services", replyTo: "estimates@example.test", recipientName: "Jordan Lee",
    number: "EST-2048", name: "Kitchen remodel estimate", totalCents: 94793, validUntil: "2026-11-18",
    baseURL: "http://127.0.0.1:3000", token: "A".repeat(43), logo: "/branding/salesmora-email-logo.png",
  },
} as const;

export const changeOrderEmailData = {
  heading: "Your change order is ready",
  introduction: (business: string) => `${business} shared this change order for your review.`,
  number: "Change order",
  action: "View change order",
  reply: "Contact the business to discuss or confirm the proposed change.",
  replyToBusiness: "Reply to this email to approve, decline, or request changes.",
  privacy: "Anyone holding this link can view the change order while the link is active. Keep it private.",
  boundary: "Viewing this change order does not accept it.",
  attribution: "This change order was created in SalesMora.ai.",
} as const;
