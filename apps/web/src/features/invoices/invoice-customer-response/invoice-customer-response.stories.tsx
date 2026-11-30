import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { confirmDialogData } from "../../../../../../packages/ui/src/feedback/confirm-dialog/confirm-dialog.data";
import { documentPanel } from "../../documents/document-ui";
import { InvoiceCustomerResponse, type InvoiceCustomerResponseProps } from "./invoice-customer-response";
import { invoiceCustomerResponseData as c } from "./invoice-customer-response.data";

const meta = {
  title: "Invoices/InvoiceCustomerResponse",
  component: InvoiceCustomerResponse,
  parameters: { layout: "fullscreen" },
  args: {
    invoiceId: c.stories.invoiceId, invoiceNumber: c.stories.invoiceNumber, totalCents: 100000,
    status: "awaiting", canRespond: true, onRespond: fn(async () => {}),
  },
  decorators: [Story => <main className="min-h-screen min-w-0 bg-canvas p-4 sm:p-8">
    <p className="mx-auto mb-6 max-w-sm text-sm leading-6 text-muted">{c.stories.notice}</p>
    <div className={`${documentPanel} mx-auto max-w-sm`}><Story /></div>
  </main>],
} satisfies Meta<typeof InvoiceCustomerResponse>;
export default meta;
type Story = StoryObj<typeof meta>;

async function dialog(element: HTMLElement) {
  return within(await within(element.ownerDocument.body).findByRole("alertdialog"));
}

function ConfirmedResponse(args: InvoiceCustomerResponseProps) {
  const [status, setStatus] = useState(args.status);
  return <InvoiceCustomerResponse {...args} status={status} onRespond={async request => {
    await args.onRespond?.(request);
    setStatus(request.decision);
  }} />;
}

export const AwaitingResponse: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.statuses.awaiting)).toBeVisible();
    await expect(canvas.getByRole("button", { name: c.accept })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: c.decline })).toBeEnabled();
  },
};

export const AcceptInvoice: Story = {
  render: args => <ConfirmedResponse {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: c.accept }));
    await expect(args.onRespond).not.toHaveBeenCalled();
    const confirmation = await dialog(canvasElement);
    await expect(confirmation.getByText(c.stories.invoiceNumber)).toBeVisible();
    await expect(confirmation.getByText("$1,000.00")).toBeVisible();
    await expect(confirmation.getByText(c.acceptDescription)).toBeVisible();
    await userEvent.click(confirmation.getByRole("button", { name: c.confirmAccept }));
    await expect(args.onRespond).toHaveBeenCalledOnce();
    await expect(args.onRespond).toHaveBeenCalledWith({ decision: "accepted", reason: "" });
    await expect(canvas.getByText(c.statuses.accepted)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: c.accept })).not.toBeInTheDocument();
  },
};

export const DeclineInvoice: Story = {
  render: args => <ConfirmedResponse {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: c.decline }));
    const confirmation = await dialog(canvasElement);
    await userEvent.type(confirmation.getByLabelText(c.reason), ` ${c.stories.reason} `);
    await userEvent.click(confirmation.getByRole("button", { name: c.confirmDecline }));
    await expect(args.onRespond).toHaveBeenCalledOnce();
    await expect(args.onRespond).toHaveBeenCalledWith({ decision: "declined", reason: c.stories.reason });
    await expect(canvas.getByText(c.statuses.declined)).toBeVisible();
    await expect(canvas.getByText(c.declined)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: c.decline })).not.toBeInTheDocument();
  },
};

export const CancelDoesNotRespond: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const opener = canvas.getByRole("button", { name: c.decline });
    await userEvent.click(opener);
    const confirmation = await dialog(canvasElement);
    await userEvent.type(confirmation.getByLabelText(c.reason), c.stories.reason);
    await userEvent.click(confirmation.getByRole("button", { name: c.cancel }));
    await waitFor(() => expect(opener).toHaveFocus());
    await expect(args.onRespond).not.toHaveBeenCalled();
    await userEvent.click(opener);
    await expect((await dialog(canvasElement)).getByLabelText(c.reason)).toHaveValue("");
  },
};

export const CallbackDoesNotImplyAcceptance: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: c.accept }));
    const confirmation = await dialog(canvasElement);
    await userEvent.click(confirmation.getByRole("button", { name: c.confirmAccept }));
    await expect(args.onRespond).toHaveBeenCalledOnce();
    await expect(canvas.getByText(c.statuses.awaiting)).toBeInTheDocument();
    await expect(canvas.queryByText(c.accepted)).not.toBeInTheDocument();
    await expect(confirmation.getByRole("button", { name: c.confirmAccept })).toBeEnabled();
  },
};

export const FailureRetainsReasonForRetry: Story = {
  args: { onRespond: fn(async () => { throw new Error(c.stories.failure); }) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: c.decline }));
    const confirmation = await dialog(canvasElement);
    await userEvent.type(confirmation.getByLabelText(c.reason), c.stories.reason);
    await userEvent.click(confirmation.getByRole("button", { name: c.confirmDecline }));
    await expect(confirmation.getByRole("alert")).toHaveTextContent(confirmDialogData.failed);
    await expect(confirmation.getByLabelText(c.reason)).toHaveValue(c.stories.reason);
    await expect(canvas.queryByText(c.declined)).not.toBeInTheDocument();
    await userEvent.click(confirmation.getByRole("button", { name: c.confirmDecline }));
    await expect(args.onRespond).toHaveBeenCalledTimes(2);
  },
};

export const PendingLocksConfirmation: Story = {
  args: { onRespond: fn(() => new Promise<void>(() => {})) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: c.decline }));
    const confirmation = await dialog(canvasElement);
    await userEvent.click(confirmation.getByRole("button", { name: c.confirmDecline }));
    await expect(confirmation.getByRole("button", { name: c.pending })).toBeDisabled();
    await expect(confirmation.getByRole("button", { name: c.cancel })).toBeDisabled();
    await expect(confirmation.getByLabelText(c.reason)).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await expect(within(canvasElement.ownerDocument.body).getByRole("alertdialog")).toBeVisible();
    await expect(args.onRespond).toHaveBeenCalledOnce();
  },
};

export const Accepted: Story = {
  args: { status: "accepted" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.accepted)).toBeVisible();
    await expect(canvas.queryByRole("button")).not.toBeInTheDocument();
  },
};

export const Declined: Story = {
  args: { status: "declined" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.declined)).toBeVisible();
    await expect(canvas.queryByRole("button")).not.toBeInTheDocument();
  },
};

export const NoResponseAccess: Story = {
  args: { canRespond: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.readOnly)).toBeVisible();
    await expect(canvas.queryByRole("button")).not.toBeInTheDocument();
    await expect(args.onRespond).not.toHaveBeenCalled();
  },
};

export const NoConnectedAction: Story = { ...NoResponseAccess, args: { onRespond: undefined } };

export const ZeroTotalCanBeAccepted: Story = {
  ...AcceptInvoice, args: { totalCents: 0 },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: c.accept }));
    const confirmation = await dialog(canvasElement);
    await expect(confirmation.getByText("$0.00")).toBeVisible();
    await userEvent.click(confirmation.getByRole("button", { name: c.confirmAccept }));
    await expect(args.onRespond).toHaveBeenCalledOnce();
    await expect(args.onRespond).toHaveBeenCalledWith({ decision: "accepted", reason: "" });
    await expect(canvas.getByText(c.accepted)).toBeVisible();
  },
};

export const Loading: Story = {
  args: { status: "loading" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("status")).toHaveTextContent(c.loading);
    await expect(canvas.queryByRole("button")).not.toBeInTheDocument();
    await expect(canvasElement).not.toHaveTextContent(c.stories.invoiceNumber);
  },
};

export const Unavailable: Story = {
  args: { status: "unavailable" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent(c.unavailable);
    await expect(canvas.queryByRole("button")).not.toBeInTheDocument();
    await expect(canvasElement).not.toHaveTextContent(c.stories.invoiceNumber);
  },
};

export const StaffRecordsAcceptance: Story = {
  args: { audience: "staff" },
  render: args => <ConfirmedResponse {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: c.staff.title })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: c.staff.accept }));
    const confirmation = await dialog(canvasElement);
    await expect(confirmation.getByText(c.staff.acceptDescription)).toBeVisible();
    await userEvent.click(confirmation.getByRole("button", { name: c.confirmAccept }));
    await expect(args.onRespond).toHaveBeenCalledWith({ decision: "accepted", reason: "" });
    await expect(canvas.getByText(c.staff.accepted)).toBeVisible();
  },
};
export const StaffRecordsDecline: Story = {
  args: { audience: "staff" },
  render: args => <ConfirmedResponse {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: c.staff.decline }));
    const confirmation = await dialog(canvasElement);
    await expect(confirmation.getByText(c.staff.declineDescription)).toBeVisible();
    await userEvent.type(confirmation.getByLabelText(c.reason), c.stories.reason);
    await userEvent.click(confirmation.getByRole("button", { name: c.confirmDecline }));
    await expect(args.onRespond).toHaveBeenCalledWith({ decision: "declined", reason: c.stories.reason });
    await expect(canvas.getByText(c.staff.declined)).toBeVisible();
  },
};
export const StaffWithoutPermission: Story = {
  args: { audience: "staff", canRespond: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.staff.readOnly)).toBeVisible();
    await expect(canvas.queryByRole("button")).not.toBeInTheDocument();
    await expect(args.onRespond).not.toHaveBeenCalled();
  },
};
