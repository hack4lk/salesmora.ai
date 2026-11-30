import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { invoiceIssuanceContentSchema, type InvoiceSendChatView } from "@salesmora/contracts";
import { invoicePaperFixture } from "../../invoices/invoice-paper/invoice-paper.data";
import { ConnectedInvoiceSend } from "./invoice-send-result";

const workspaceId = "00000000-0000-4000-8000-000000000101";
const invoiceId = "00000000-0000-4000-8000-000000000102";
const content = invoiceIssuanceContentSchema.parse({
  ...invoicePaperFixture, business: { ...invoicePaperFixture.business, logoPath: null, requireServiceAddress: false },
});
const initial: InvoiceSendChatView = {
  ticket: { id: "00000000-0000-4000-8000-000000000103", actionType: "invoice.send", invoiceId,
    inputHash: "a".repeat(64), authorizationVersion: "b".repeat(64), snapshotHash: "c".repeat(64),
    createdAt: "2026-11-28T15:00:00.000Z", expiresAt: "2026-11-28T15:15:00.000Z", state: "pending" },
  invoice: { invoiceId, snapshotHash: "c".repeat(64), issuedAt: "2026-11-28T14:00:00.000Z",
    paper: { formatVersion: 1, content: { ...content, number: "INV-0001" },
      amounts: { lineAmountsCents: [100000], subtotalCents: 100000, discountCents: 0, taxCents: 0, totalCents: 100000 } } },
  delivery: { state: "ready", invoiceId, canSend: true, canCreateLink: true, deliveryAvailable: true,
    publicLinkPath: `/i/${"A".repeat(43)}`, recipientEmail: "jordan@example.test",
    customerResponse: { status: "awaiting", respondedAt: null, reason: "" },
    delivery: { state: "not-sent", recipientEmail: null, updatedAt: null, nextAttemptAt: null, failureMessage: null } },
  recipientEmail: "jordan@example.test", receipt: null,
};
function mockReview(input: InvoiceSendChatView) {
  const original = globalThis.fetch;
  let view = structuredClone(input);
  globalThis.fetch = fn(async (_input, request) => {
    if (request?.method === "POST") {
      const { decision } = JSON.parse(String(request.body));
      view = decision === "confirm" ? { ...view, ticket: { ...view.ticket, state: "confirmed" },
        receipt: { deliveryId: "00000000-0000-4000-8000-000000000104", state: "queued" } }
        : { ...view, ticket: { ...view.ticket, state: "cancelled" } };
    }
    return Response.json({ view });
  });
  return () => { globalThis.fetch = original; };
}
const meta = {
  title: "Assistant/ConnectedInvoiceSend", component: ConnectedInvoiceSend,
  args: { ticket: initial.ticket, workspaceId, onRefresh: fn(async () => {}) },
  beforeEach: () => mockReview(initial),
} satisfies Meta<typeof ConnectedInvoiceSend>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Confirm: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const email = await canvas.findByRole("textbox", { name: /Delivery email/ });
    await expect(email).toHaveValue("jordan@example.test");
    await expect(email).toHaveAttribute("readonly");
    await userEvent.click(canvas.getByRole("button", { name: "Send invoice" }));
    await expect(await canvas.findByText("Email queued. Delivery is not yet confirmed.")).toBeVisible();
    await expect(args.onRefresh).toHaveBeenCalledTimes(1);
  },
};
export const Cancel: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Cancel review" }));
    await expect(await canvas.findByText("This delivery review is cancelled.")).toBeVisible();
    await expect(args.onRefresh).toHaveBeenCalledTimes(1);
  },
};
