import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { InvoiceVoidPage } from "./invoice-void-page";

const meta = {
  title: "Invoices/InvoiceVoidPage",
  component: InvoiceVoidPage,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => <main className="min-w-0 bg-canvas p-4 sm:p-8"><Story /></main>,
  ],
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
} satisfies Meta<typeof InvoiceVoidPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unpaid: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: "Invoice INV-1048" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Void invoice" }));
    await userEvent.type(canvas.getByLabelText("Reason for voiding"), "Issued in error");
    await userEvent.click(canvas.getByRole("button", { name: "Confirm void" }));
    await expect(args.onVoid).toHaveBeenCalledWith("Issued in error");
  },
};

export const Paid: Story = {
  args: { status: "paid" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Reverse the recorded payment before voiding this invoice.")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Void invoice" })).not.toBeInTheDocument();
  },
};
