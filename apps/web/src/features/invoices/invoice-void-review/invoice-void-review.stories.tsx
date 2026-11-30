import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { InvoiceVoidReview } from "./invoice-void-review";

const meta = {
  title: "Invoices/InvoiceVoidReview",
  component: InvoiceVoidReview,
  parameters: { layout: "centered" },
  args: {
    status: "unpaid",
    invoiceId: "00000000-0000-4000-8000-000000000148",
    invoiceNumber: "INV-1048",
    invoiceName: "Hall renovation",
    customerName: "Jordan Lee",
    issueDate: "2026-11-25",
    totalCents: 380000,
    canVoid: true,
    onVoid: fn(),
  },
} satisfies Meta<typeof InvoiceVoidReview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unpaid: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Void invoice" }));
    await userEvent.type(canvas.getByLabelText("Reason for voiding"), "   ");
    await userEvent.click(canvas.getByRole("button", { name: "Confirm void" }));
    await expect(canvas.getByRole("alert")).toHaveTextContent("Enter a reason for voiding.");
    await expect(args.onVoid).not.toHaveBeenCalled();
    await userEvent.clear(canvas.getByLabelText("Reason for voiding"));
    await userEvent.type(canvas.getByLabelText("Reason for voiding"), " Issued in error ");
    await userEvent.click(canvas.getByRole("button", { name: "Confirm void" }));
    await expect(args.onVoid).toHaveBeenCalledWith("Issued in error");
    await expect(canvas.queryByText("Invoice voided.")).not.toBeInTheDocument();
  },
};

export const ZeroTotal: Story = {
  args: { status: "noPaymentRequired", totalCents: 0 },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: "Void invoice" })).toBeVisible();
  },
};

export const Paid: Story = {
  args: { status: "paid" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("button", { name: "Void invoice" })).not.toBeInTheDocument();
    await expect(canvas.getByText("Reverse the recorded payment before voiding this invoice.")).toBeVisible();
  },
};

export const NoAccess: Story = {
  args: { canVoid: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("button", { name: "Void invoice" })).not.toBeInTheDocument();
  },
};

export const Voided: Story = {
  args: { status: "void" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("status")).toHaveTextContent("Invoice voided.");
    await expect(canvas.queryByRole("button", { name: "Void invoice" })).not.toBeInTheDocument();
  },
};
