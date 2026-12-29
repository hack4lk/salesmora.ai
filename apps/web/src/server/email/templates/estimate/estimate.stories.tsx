import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";
import { renderEstimateChangeOrderEmail, renderEstimateEmail, type EstimateEmailInput } from "@salesmora/data/email/estimate";
import { changeOrderEmailData, estimateEmailData as copy } from "@salesmora/data/email/estimate-data";

function EmailFrame({ email, title, frame }: {
  email: { html: string; subject: string; replyTo?: string }; title: string; frame: string;
}) {
  return <main className="mx-auto grid w-full max-w-2xl gap-6 p-4 sm:p-8">
    <header><h1 className="m-0 text-heading font-semibold">{title}</h1>
      <p>{copy.stories.notice}</p><p>{email.subject}</p><p>{copy.stories.replyToLabel}: {email.replyTo}</p></header>
    <iframe title={frame} srcDoc={email.html} sandbox="allow-same-origin"
      className="min-h-screen w-full rounded-xl border border-line bg-canvas" />
  </main>;
}

function EmailPreview(input: EstimateEmailInput) {
  return <EmailFrame email={renderEstimateEmail(input, copy.stories.logo)} title={copy.stories.title} frame={copy.stories.frame} />;
}
const meta = {
  title: "Email/Estimate", component: EmailPreview,
  args: copy.stories, parameters: { layout: "fullscreen" },
} satisfies Meta<typeof EmailPreview>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  play: async ({ args }) => {
    const email = renderEstimateEmail(args);
    await expect(email.html).toContain(copy.attribution);
    await expect(email.html).toContain(`href="${copy.learnMoreURL}"`);
    await expect(email.text).toContain(`${copy.attribution} ${copy.learnMore}: ${copy.learnMoreURL}`);
  },
};
export const EscapedContent: Story = {
  args: { businessName: "Fixture <script>alert(1)</script> & Co", name: "Replace <img src=x> pipes" },
  play: async ({ args }) => {
    const email = renderEstimateEmail(args);
    await expect(email.html).not.toContain("<script>");
    await expect(email.html).not.toContain("<img src=x>");
    await expect(email.html).toContain("&lt;script&gt;");
  },
};
export const Mobile: Story = { globals: { viewport: { value: "phone", isRotated: false } } };
export const WithPayment: Story = {
  args: { paymentLink: "https://payments.example.test/checkout?token=fictional&estimate=EST-2048" },
  play: async ({ args }) => {
    const email = renderEstimateEmail(args);
    await expect(email.html).not.toContain("The business has provided an external payment option for this estimate.");
    await expect(email.html).toContain(`>${copy.payment.action}</a>`);
    await expect(email.text).toContain(args.paymentLink!);
  },
};
export const PlainText: Story = {
  render: args => <pre className="mx-auto max-w-2xl whitespace-pre-wrap p-6">{renderEstimateEmail(args).text}</pre>,
};

export const ChangeOrder: Story = {
  args: { subject: "Change order CO-01 from Harbor Home Services", name: "Add an outlet by the island" },
  render: args => <EmailFrame email={renderEstimateChangeOrderEmail({
    orderId: "00000000-0000-4000-8000-000000000001", queuedAt: new Date("2026-11-01T12:00:00Z"),
    recipient: "customer@example.test", subject: args.subject, token: args.token,
    businessName: args.businessName, replyTo: args.replyTo, recipientName: args.recipientName, number: "CO-01", title: args.name,
  }, args.baseURL, copy.stories.logo)} title="Change order email" frame="Change order email preview" />,
  play: async ({ canvasElement }) => {
    const frame = canvasElement.querySelector("iframe");
    await expect(frame?.srcdoc).toContain(changeOrderEmailData.heading);
    await expect(frame?.srcdoc).toContain(`src="${copy.stories.logo}"`);
    await expect(frame?.srcdoc).toContain(`>${changeOrderEmailData.action}</a>`);
  },
};
