import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import type { InvoicePaymentChatView } from "@salesmora/contracts";
import { ConnectedInvoicePayment } from "./invoice-payment-result";

const workspaceId = "00000000-0000-4000-8000-000000000101";
const invoiceId = "00000000-0000-4000-8000-000000000102";
const initial: InvoicePaymentChatView = {
  ticket: {
    id: "00000000-0000-4000-8000-000000000103", actionType: "invoice.payment.record", invoiceId,
    inputHash: "a".repeat(64), authorizationVersion: "b".repeat(64), snapshotHash: "c".repeat(64),
    createdAt: "2026-11-28T15:00:00.000Z", expiresAt: "2026-11-28T15:15:00.000Z", state: "pending",
  },
  invoice: {
    workspaceId, invoiceId, snapshotHash: "c".repeat(64), status: "unpaid", invoiceNumber: "INV-1048",
    customerName: "Jordan Lee", issueDate: "2026-11-25", dueDate: "2026-12-25", totalCents: 380000,
    defaultPaymentDate: "2026-11-28", currentPaymentId: null, paymentDate: null, recordedBy: null,
    history: [], canManagePayments: true,
  },
  paymentDate: "2026-11-27", amount: "3800.00", reason: null, receipt: null,
};
function mockReview(input: InvoicePaymentChatView) {
  const original = globalThis.fetch;
  let view = structuredClone(input);
  globalThis.fetch = fn(async (_input, request) => {
    if (request?.method === "POST") {
      const { decision } = JSON.parse(String(request.body));
      if (decision === "confirm") {
        const eventId = "00000000-0000-4000-8000-000000000104";
        const recording = view.ticket.actionType === "invoice.payment.record";
        view = { ...view, ticket: { ...view.ticket, state: "confirmed" }, invoice: recording ? {
          ...view.invoice, status: "paid", currentPaymentId: eventId, paymentDate: view.paymentDate, recordedBy: "Owner",
        } : { ...view.invoice, status: "unpaid", currentPaymentId: null, paymentDate: null, recordedBy: null },
        receipt: { invoiceId, eventId, action: recording ? "recorded" : "reversed" } };
      } else view = { ...view, ticket: { ...view.ticket, state: "cancelled" } };
    }
    return Response.json({ view });
  });
  return () => { globalThis.fetch = original; };
}
const meta = {
  title: "Assistant/ConnectedInvoicePayment",
  component: ConnectedInvoicePayment,
  args: { ticket: initial.ticket, workspaceId, onRefresh: fn(async () => {}) },
  beforeEach: () => mockReview(initial),
} satisfies Meta<typeof ConnectedInvoicePayment>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Record: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Record full payment" }));
    await expect(canvas.getByLabelText("Date received")).toHaveValue("2026-11-27");
    await expect(canvas.getByLabelText("Date received")).toHaveAttribute("readonly");
    await userEvent.click(canvas.getByRole("button", { name: /^Record payment$/ }));
    await expect(await canvas.findByText(/Full payment recorded on/)).toBeVisible();
    await expect(args.onRefresh).toHaveBeenCalledTimes(1);
  },
};
export const MissingAmount: Story = {
  beforeEach: () => mockReview({ ...initial, amount: null }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Provide the full amount and payment date in chat and request a fresh review.")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Record full payment" })).not.toBeInTheDocument();
  },
};
const reversal: InvoicePaymentChatView = {
  ...initial, ticket: { ...initial.ticket, actionType: "invoice.payment.reverse" },
  invoice: { ...initial.invoice, status: "paid", currentPaymentId: "00000000-0000-4000-8000-000000000105",
    paymentDate: "2026-11-27", recordedBy: "Owner" },
  paymentDate: null, amount: null, reason: "Recorded in error",
};
export const Reverse: Story = {
  args: { ticket: reversal.ticket },
  beforeEach: () => mockReview(reversal),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Reverse payment record" }));
    await expect(canvas.getByLabelText("Reason for correction")).toHaveValue("Recorded in error");
    await expect(canvas.getByLabelText("Reason for correction")).toHaveAttribute("readonly");
    await userEvent.click(canvas.getByRole("button", { name: "Confirm reversal" }));
    await expect(await canvas.findByText("No payment recorded")).toBeVisible();
    await expect(args.onRefresh).toHaveBeenCalledTimes(1);
  },
};
