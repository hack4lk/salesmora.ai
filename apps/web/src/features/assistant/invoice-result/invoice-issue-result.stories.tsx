import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { invoiceIssuanceContentSchema, type InvoiceIssueChatView } from "@salesmora/contracts";
import { invoicePaperFixture } from "../../invoices/invoice-paper/invoice-paper.data";
import { invoiceDeliveryReviewData } from "../../invoices/invoice-delivery-review/invoice-delivery-review.data";
import { ConnectedInvoiceIssue } from "./invoice-issue-result";

const workspaceId = "00000000-0000-4000-8000-000000000101";
const invoiceId = "00000000-0000-4000-8000-000000000102";
const content = invoiceIssuanceContentSchema.parse({
  ...invoicePaperFixture, business: { ...invoicePaperFixture.business, logoPath: null, requireServiceAddress: false },
});
const initial: InvoiceIssueChatView = {
  ticket: { id: "00000000-0000-4000-8000-000000000103", actionType: "invoice.issue", invoiceId,
    inputHash: "a".repeat(64), authorizationVersion: "b".repeat(64), reviewHash: "c".repeat(64),
    createdAt: "2026-11-28T15:00:00.000Z", expiresAt: "2026-11-28T15:15:00.000Z", state: "pending" },
  review: { workspaceId, invoiceId, version: 1, issueDate: content.issueDate, dueDate: content.dueDate,
    canIssue: true, issues: [], reviewHash: "c".repeat(64), paper: { formatVersion: 1, content,
      amounts: { lineAmountsCents: [100000], subtotalCents: 100000, discountCents: 0, taxCents: 0, totalCents: 100000 } } },
  receipt: null,
};
function mockReview(input: InvoiceIssueChatView) {
  const original = globalThis.fetch;
  let view = structuredClone(input);
  globalThis.fetch = fn(async (_input, request) => {
    if (request?.method === "POST") {
      const { decision } = JSON.parse(String(request.body));
      view = decision === "confirm" ? { ...view, ticket: { ...view.ticket, state: "confirmed" },
        receipt: { invoiceId, number: "INV-0001", snapshotHash: "d".repeat(64), issuedAt: "2026-11-28T15:01:00.000Z" } }
        : { ...view, ticket: { ...view.ticket, state: "cancelled" } };
    }
    return Response.json({ view });
  });
  return () => { globalThis.fetch = original; };
}
const meta = {
  title: "Assistant/ConnectedInvoiceIssue", component: ConnectedInvoiceIssue,
  args: { ticket: initial.ticket, workspaceId, onRefresh: fn(async () => {}) },
  beforeEach: () => mockReview(initial),
} satisfies Meta<typeof ConnectedInvoiceIssue>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Confirm: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("button", { name: "Send invoice" })).not.toBeInTheDocument();
    await userEvent.click(await canvas.findByRole("button", { name: invoiceDeliveryReviewData.save }));
    await expect(await canvas.findByText("Invoice INV-0001 issued. No email was sent.")).toBeVisible();
    await expect(args.onRefresh).toHaveBeenCalledTimes(1);
  },
};
export const Cancel: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Cancel review" }));
    await expect(await canvas.findByText("This invoice review is cancelled.")).toBeVisible();
    await expect(args.onRefresh).toHaveBeenCalledTimes(1);
  },
};
