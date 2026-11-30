import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, userEvent, within } from "storybook/test";
import {
  InvoicePaymentRecording,
  type InvoicePaymentRecordingProps,
} from "./invoice-payment-recording";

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
  title: "Invoices/InvoicePaymentRecording",
  component: InvoicePaymentRecording,
  args: baseArgs,
  decorators: [
    (Story) => (
      <div className="mx-auto max-w-3xl p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof InvoicePaymentRecording>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unpaid: Story = {};

export const RecordFullPayment: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole("button", { name: "Record full payment" }),
    );
    const date = canvas.getByLabelText("Date received");
    await expect(date).toHaveValue("2026-11-27");
    await expect(
      canvas.queryByText(
        "Choose the date the full payment was received.",
        { exact: true },
      ),
    ).not.toBeInTheDocument();
    await userEvent.clear(date);
    await expect(date).not.toBeValid();
    fireEvent.change(date, { target: { value: "2026-11-27" } });
    const payment = canvas.getByRole("region", { name: "Payment record" });
    const amountLabel = within(payment).getByText("Amount to record", {
      exact: true,
    });
    const amount = within(payment).getByText("$1,000.00", { exact: true });
    await expect(
      Math.abs(
        amountLabel.getBoundingClientRect().top -
          amount.getBoundingClientRect().top,
      ),
    ).toBeLessThanOrEqual(1);
    await expect(
      within(payment).queryByText(
        "The full outstanding balance is recorded. Partial payments are not supported.",
        { exact: true },
      ),
    ).not.toBeInTheDocument();
    await expect(
      within(payment).queryByText(
        "Only continue after confirming the funds were received. Saving this record does not charge the customer.",
        { exact: true },
      ),
    ).not.toBeInTheDocument();
    await userEvent.click(
      canvas.getByRole("button", { name: "Record payment" }),
    );
    await expect(args.onRecordPayment).toHaveBeenCalledWith("2026-11-27");
    await expect(args.onReversePayment).not.toHaveBeenCalled();
  },
};

export const OverdueCanStillBeRecorded: Story = {
  args: { status: "overdue" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Overdue", { exact: true })).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: "Record full payment" }),
    ).toBeEnabled();
  },
};

export const PaidCanBeReversed: Story = {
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
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Paid", { exact: true })).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", { name: "Reverse payment record" }),
    );
    const reason = canvas.getByLabelText("Reason for correction");
    await userEvent.click(
      canvas.getByRole("button", { name: "Confirm reversal" }),
    );
    await expect(reason).not.toBeValid();
    fireEvent.change(reason, { target: { value: "   " } });
    await userEvent.click(
      canvas.getByRole("button", { name: "Confirm reversal" }),
    );
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "Enter a reason for this correction.",
    );
    fireEvent.change(reason, {
      target: { value: "Duplicate payment record" },
    });
    await userEvent.click(
      canvas.getByRole("button", { name: "Confirm reversal" }),
    );
    await expect(args.onReversePayment).toHaveBeenCalledWith(
      "Duplicate payment record",
    );
    await expect(canvas.getByText(/does not refund or move money/i)).toBeVisible();
  },
};

export const ReversedHistory: Story = {
  args: {
    history: [
      {
        id: "payment-1",
        action: "recorded",
        amountCents: 100000,
        date: "2026-11-25",
        actor: "Ava Morgan",
      },
      {
        id: "payment-2",
        action: "reversed",
        amountCents: 100000,
        date: "2026-11-26",
        actor: "Ava Morgan",
        reason: "Duplicate payment record",
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Reversed · Unpaid")).toBeVisible();
    await expect(
      canvas.getByText(/Duplicate payment record/),
    ).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: "Record full payment" }),
    ).toBeEnabled();
  },
};

export const NoPaymentRequired: Story = {
  args: { status: "noPaymentRequired", totalCents: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const invoice = canvas.getByRole("region", { name: "Invoice INV-1048" });
    const payment = canvas.getByRole("region", { name: "Payment record" });
    await expect(
      within(invoice).getByText("Total", { exact: true }),
    ).toBeVisible();
    await expect(
      within(invoice).getByText("No payment required", { exact: true }),
    ).toBeVisible();
    await expect(
      within(payment).getByText("No payment required", { exact: true }),
    ).toBeVisible();
    await expect(
      canvas.queryByRole("button", { name: "Record full payment" }),
    ).not.toBeInTheDocument();
  },
};

export const Voided: Story = {
  args: { status: "void", canManagePayments: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(within(canvas.getByRole("region", { name: "Invoice INV-1048" })).getByText("Void")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Record full payment" })).not.toBeInTheDocument();
    await expect(canvas.queryByText("Full amount due")).not.toBeInTheDocument();
  },
};

export const ReadOnly: Story = {
  args: { canManagePayments: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByRole("button", { name: "Record full payment" }),
    ).not.toBeInTheDocument();
  },
};

export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("button", { name: "Record full payment" }),
    ).toBeDisabled();
  },
};

export const ActionError: Story = {
  args: { error: "The payment could not be recorded. Try again." },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "The payment could not be recorded. Try again.",
    );
  },
};

export const Loading: Story = {
  args: { status: "loading" },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("status"),
    ).toHaveTextContent("Loading invoice payment information");
  },
};

export const Unavailable: Story = {
  args: { status: "unavailable" },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("alert"),
    ).toHaveTextContent("Invoice payment information is unavailable");
  },
};
