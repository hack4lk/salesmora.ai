import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import type { InvoiceConversionChatView } from "@salesmora/contracts";
import { directConversionReview } from "../../documents/document-intake/document-intake.data";
import { ConnectedInvoiceConversion } from "./invoice-conversion-result";

const initial: InvoiceConversionChatView = {
  ticket: { id: "00000000-0000-4000-8000-000000000103", actionType: "invoice.convert",
    estimateId: directConversionReview.estimateId, inputHash: "a".repeat(64), authorizationVersion: "b".repeat(64),
    snapshotHash: directConversionReview.snapshotHash, createdAt: "2026-11-28T15:00:00.000Z",
    expiresAt: "2026-11-28T15:15:00.000Z", state: "pending" },
  review: directConversionReview, receipt: null,
};
function mockReview() {
  const original = globalThis.fetch;
  let view = structuredClone(initial);
  globalThis.fetch = fn(async (_input, request) => {
    if (request?.method === "POST") {
      const { decision } = JSON.parse(String(request.body));
      view = decision === "confirm" ? { ...view, ticket: { ...view.ticket, state: "confirmed" },
        receipt: { invoiceId: "00000000-0000-4000-8000-000000000104", state: "created" } }
        : { ...view, ticket: { ...view.ticket, state: "cancelled" } };
    }
    return Response.json({ view });
  });
  return () => { globalThis.fetch = original; };
}
const meta = {
  title: "Assistant/ConnectedInvoiceConversion", component: ConnectedInvoiceConversion,
  args: { ticket: initial.ticket, workspaceId: initial.review.workspaceId, onRefresh: fn(async () => {}) },
  beforeEach: mockReview,
} satisfies Meta<typeof ConnectedInvoiceConversion>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Confirm: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/EST-2048/)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Convert to invoice Draft" }));
    await expect(await canvas.findByRole("link", { name: "Open Draft" })).toHaveAttribute("href", "/invoices/00000000-0000-4000-8000-000000000104");
    await expect(args.onRefresh).toHaveBeenCalledTimes(1);
  },
};
export const Cancel: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Cancel review" }));
    await expect(await canvas.findByText("This conversion review is cancelled.")).toBeVisible();
    await expect(args.onRefresh).toHaveBeenCalledTimes(1);
  },
};
