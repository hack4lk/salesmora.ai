import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import type { InvoiceDraftChatView } from "@salesmora/contracts";
import { invoiceDetailsPageStoryValues } from "../../invoices/invoice-details-page/invoice-details-page.data";
import { ConnectedInvoiceDraft } from "./invoice-draft-result";

const workspaceId = "00000000-0000-4000-8000-000000000101";
const customerId = "00000000-0000-4000-8000-000000000102";
const initial: InvoiceDraftChatView = {
  ticket: { id: "00000000-0000-4000-8000-000000000103", actionType: "invoice.create",
    inputHash: "a".repeat(64), authorizationVersion: "b".repeat(64), createdAt: "2026-11-28T15:00:00.000Z",
    expiresAt: "2026-11-28T15:15:00.000Z", state: "pending" },
  workspaceId, customerId,
  parent: { type: "customer", id: customerId, number: "CU-1048", name: "Jordan Lee", status: "Active",
    service: "", customer: { id: customerId, name: "Jordan Lee" }, contactName: "Jordan Lee",
    recipientEmail: "jordan@example.test", serviceAddress: "18 Maple Street" },
  members: [{ id: "member-alex", name: "Alex Morgan" }],
  current: null,
  proposed: { ...invoiceDetailsPageStoryValues, paymentLink: "https://example.test/pay",
    items: invoiceDetailsPageStoryValues.items.map(item => ({ description: item.description, quantity: item.quantity,
      unitPrice: item.unitPrice, taxable: item.taxable, included: item.included })) },
  receipt: null,
};
const update: InvoiceDraftChatView = {
  ...initial, ticket: { ...initial.ticket, actionType: "invoice.update" },
  current: { id: "00000000-0000-4000-8000-000000000104", customerId, parentType: "customer", parentId: customerId,
    version: 1, updatedAt: "2026-11-28T15:00:00.000Z", values: { ...initial.proposed,
      details: { ...initial.proposed.details, name: "Original invoice" } }, canEdit: true, contextState: "ready" },
};
function mockReview(initialView: InvoiceDraftChatView) {
  const original = globalThis.fetch;
  let view = structuredClone(initialView);
  globalThis.fetch = fn(async (_input, request) => {
    if (request?.method === "POST") {
      const { decision } = JSON.parse(String(request.body));
      view = decision === "confirm" ? { ...view, ticket: { ...view.ticket, state: "confirmed" },
        receipt: { id: "00000000-0000-4000-8000-000000000104", version: view.current ? 2 : 1, updatedAt: "2026-11-28T15:01:00.000Z" } }
        : { ...view, ticket: { ...view.ticket, state: "cancelled" } };
    }
    return Response.json({ view });
  });
  return () => { globalThis.fetch = original; };
}
const meta = {
  title: "Assistant/ConnectedInvoiceDraft", component: ConnectedInvoiceDraft,
  args: { ticket: initial.ticket, workspaceId, onRefresh: fn(async () => {}) },
  beforeEach: () => mockReview(initial),
} satisfies Meta<typeof ConnectedInvoiceDraft>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Confirm: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Kitchen remodel invoice")).toBeVisible();
    await expect(canvas.getByRole("link", { name: "https://example.test/pay" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Create invoice Draft" }));
    await expect(await canvas.findByRole("link", { name: "Open Draft" })).toHaveAttribute("href", "/invoices/00000000-0000-4000-8000-000000000104");
    await expect(args.onRefresh).toHaveBeenCalledTimes(1);
  },
};
export const Cancel: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Cancel review" }));
    await expect(await canvas.findByText("This invoice Draft review is cancelled.")).toBeVisible();
    await expect(args.onRefresh).toHaveBeenCalledTimes(1);
  },
};
export const Update: Story = {
  args: { ticket: update.ticket },
  beforeEach: () => mockReview(update),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText("Current saved Draft"));
    await expect(canvas.getByText("Original invoice")).toBeVisible();
    await expect(canvas.getByText("Kitchen remodel invoice")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Confirm invoice changes" }));
    await expect(await canvas.findByRole("link", { name: "Open Draft" })).toBeVisible();
  },
};
