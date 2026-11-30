import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import type { InvoiceVoidChatView } from "@salesmora/contracts";
import { ConnectedInvoiceVoid } from "./invoice-void-result";

const workspaceId = "00000000-0000-4000-8000-000000000101";
const invoiceId = "00000000-0000-4000-8000-000000000102";
const initial: InvoiceVoidChatView = {
  ticket: {
    id: "00000000-0000-4000-8000-000000000103", actionType: "invoice.void", invoiceId,
    inputHash: "a".repeat(64), authorizationVersion: "b".repeat(64), snapshotHash: "c".repeat(64),
    createdAt: "2026-11-28T15:00:00.000Z", expiresAt: "2026-11-28T15:15:00.000Z", state: "pending",
  },
  invoice: {
    workspaceId, invoiceId, snapshotHash: "c".repeat(64), status: "unpaid", invoiceNumber: "INV-1048",
    invoiceName: "Hall renovation", customerName: "Jordan Lee", issueDate: "2026-11-25",
    totalCents: 380000, canVoid: true,
  },
  reason: "Issued in error", receipt: null,
};
function mockReview(reason = initial.reason) {
  const original = globalThis.fetch;
  let view: InvoiceVoidChatView = structuredClone({ ...initial, reason });
  globalThis.fetch = fn(async (_input, request) => {
    if (request?.method === "POST") {
      const { decision } = JSON.parse(String(request.body));
      view = decision === "confirm" ? {
        ...view, ticket: { ...view.ticket, state: "confirmed" }, invoice: { ...view.invoice, status: "void" },
        receipt: { invoiceId, state: "void" },
      } : { ...view, ticket: { ...view.ticket, state: "cancelled" } };
    }
    return Response.json({ view });
  });
  return () => { globalThis.fetch = original; };
}
const meta = {
  title: "Assistant/ConnectedInvoiceVoid",
  component: ConnectedInvoiceVoid,
  args: { ticket: initial.ticket, workspaceId, onRefresh: fn(async () => {}) },
  beforeEach: () => mockReview(),
} satisfies Meta<typeof ConnectedInvoiceVoid>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Confirm: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Void invoice" }));
    await expect(canvas.getByLabelText("Reason for voiding")).toHaveValue("Issued in error");
    await expect(canvas.getByLabelText("Reason for voiding")).toHaveAttribute("readonly");
    await userEvent.click(canvas.getByRole("button", { name: "Confirm void" }));
    await expect(await canvas.findByText("Invoice voided.")).toBeVisible();
    await expect(args.onRefresh).toHaveBeenCalledTimes(1);
  },
};
export const MissingReason: Story = {
  beforeEach: () => mockReview(""),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Provide a reason in chat and request a fresh review.")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Void invoice" })).not.toBeInTheDocument();
  },
};
