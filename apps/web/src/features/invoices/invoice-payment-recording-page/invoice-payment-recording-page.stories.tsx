import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import type { InvoicePaymentRecordingProps } from "../invoice-payment-recording/invoice-payment-recording";
import { InvoicePaymentRecordingPage } from "./invoice-payment-recording-page";
import { invoicePaymentRecordingPageData as c } from "./invoice-payment-recording-page.data";

const baseArgs: InvoicePaymentRecordingProps = {
  status: "unpaid",
  invoiceNumber: "INV-1048",
  customerName: "Jordan Lee · Harbor Home Services",
  issueDate: "2026-11-01",
  dueDate: "2026-11-20",
  totalCents: 100000,
  defaultPaymentDate: "2026-11-27",
  canManagePayments: true,
  onRecordPayment: fn(),
  onReversePayment: fn(),
};

const meta = {
  title: "Invoices/InvoicePaymentRecordingPage",
  component: InvoicePaymentRecordingPage,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <main className="min-w-0 bg-canvas p-4 sm:p-8">
        <p className="mx-auto mb-4 max-w-3xl text-sm text-muted">
          {c.stories.notice}
        </p>
        <Story />
      </main>
    ),
  ],
  args: baseArgs,
} satisfies Meta<typeof InvoicePaymentRecordingPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const UnpaidInvoice: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("heading", { name: "Record invoice payment" }),
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", { name: "Record full payment" }),
    );
    await userEvent.click(
      canvas.getByRole("button", { name: "Record payment" }),
    );
    await expect(args.onRecordPayment).toHaveBeenCalledWith("2026-11-27");
    await expect(args.onReversePayment).not.toHaveBeenCalled();
  },
};

export const PaidInvoice: Story = {
  args: {
    status: "paid",
    paymentDate: "2026-11-25",
    recordedBy: "Ava Morgan",
    history: [
      {
        id: "payment-1",
        action: "recorded",
        amountCents: 100000,
        date: "2026-11-25",
        actor: "Ava Morgan",
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Paid", { exact: true })).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: "Reverse payment record" }),
    ).toBeEnabled();
    await expect(
      canvas.getByRole("heading", { name: "Record invoice payment" }),
    ).toBeVisible();
  },
};
