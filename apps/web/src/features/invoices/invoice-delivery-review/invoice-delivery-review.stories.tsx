import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, userEvent, within } from "storybook/test";
import { InvoiceDeliveryReview, type InvoiceDeliveryReviewProps } from "./invoice-delivery-review";
import { invoiceDeliveryReviewData as c } from "./invoice-delivery-review.data";

function DeliveryStory(props: InvoiceDeliveryReviewProps) {
  const [email, setEmail] = useState(props.email);
  return <InvoiceDeliveryReview {...props} email={email} onEmailChange={props.onEmailChange ? next => {
    setEmail(next);
    props.onEmailChange?.(next);
  } : undefined} />;
}

const meta = {
  title: "Invoices/InvoiceDeliveryReview",
  component: InvoiceDeliveryReview,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto grid max-w-3xl gap-4 bg-canvas p-4 sm:p-8">
    <p className="m-0 text-sm text-muted">{c.stories.notice}</p><Story />
  </main>],
  args: {
    state: { kind: "draft" },
    email: c.stories.email,
    canIssue: true,
    canSend: true,
    reviewReady: true,
    onEmailChange: fn(),
    onSaveWithoutEmail: fn(),
    onSend: fn(),
  },
  render: args => <DeliveryStory {...args} />,
} satisfies Meta<typeof InvoiceDeliveryReview>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Draft: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.draftEffects)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: c.save }));
    await expect(args.onSaveWithoutEmail).toHaveBeenCalledOnce();
    await expect(args.onSend).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: c.send }));
    await expect(args.onSend).toHaveBeenCalledWith(c.stories.email);
  },
};

export const InvalidEmail: Story = {
  args: { email: "" },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const email = canvas.getByRole("textbox", { name: /Delivery email/ });
    await expect(email).toBeInvalid();
    await expect(canvas.getByRole("button", { name: c.send })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: c.save }));
    await expect(args.onSaveWithoutEmail).toHaveBeenCalledOnce();
    fireEvent.change(email, { target: { value: "invalid" } });
    await expect(canvas.getByRole("button", { name: c.send })).toBeDisabled();
    fireEvent.change(email, { target: { value: "review@example.test" } });
    await userEvent.click(canvas.getByRole("button", { name: c.send }));
    await expect(args.onSend).toHaveBeenCalledWith("review@example.test");
  },
};

export const IssuedWithoutEmail: Story = {
  args: { state: { kind: "issued", delivery: "not-sent" }, canIssue: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("button", { name: c.save })).not.toBeInTheDocument();
    await expect(canvas.getByText(c.issuedEffects)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: c.send }));
    await expect(args.onSend).toHaveBeenCalledWith(c.stories.email);
  },
};

export const CopyCustomerLink: Story = {
  args: {
    state: { kind: "issued", delivery: "not-sent" },
    canIssue: false,
    canCreateLink: true,
    publicLink: `https://app.example.test/i/${"A".repeat(43)}`,
    onCopyLink: fn(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: c.copyLink }));
    await expect(args.onCopyLink).toHaveBeenCalledWith(args.publicLink);
    await expect(canvas.getByRole("link", { name: c.openLink })).toHaveAttribute("href", args.publicLink);
  },
};

export const NoLinkPermission: Story = {
  args: {
    state: { kind: "issued", delivery: "not-sent" },
    canIssue: false,
    canCreateLink: false,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("region", { name: c.customerLinkLabel })).not.toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: c.createLink })).not.toBeInTheDocument();
  },
};

export const CreateCustomerLink: Story = {
  args: {
    state: { kind: "issued", delivery: "not-sent" },
    canIssue: false,
    canCreateLink: true,
    onCreateLink: fn(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: c.createLink }));
    await expect(args.onCreateLink).toHaveBeenCalledOnce();
  },
};

export const EmailQueued: Story = {
  args: { state: { kind: "issued", delivery: "queued" } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.delivery.queued.description)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: c.send })).not.toBeInTheDocument();
    await expect(args.onSend).not.toHaveBeenCalled();
  },
};

export const EmailSent: Story = {
  args: { state: { kind: "issued", delivery: "sent" } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.delivery.sent.description)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: c.resend }));
    await expect(args.onSend).toHaveBeenCalledWith(c.stories.email);
  },
};

export const EmailFailed: Story = {
  args: { state: { kind: "issued", delivery: "failed" } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.delivery.failed.description)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: c.retryDelivery }));
    await expect(args.onSend).toHaveBeenCalledWith(c.stories.email);
  },
};

export const SentWithoutSendPermission: Story = {
  args: { state: { kind: "issued", delivery: "sent" }, canSend: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.delivery.sent.description)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: c.resend })).not.toBeInTheDocument();
  },
};

export const ChangedReview: Story = {
  args: { reviewReady: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.reviewUnavailable)).toBeVisible();
    await expect(canvas.getByRole("button", { name: c.send })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: c.save })).toBeDisabled();
    await expect(args.onSend).not.toHaveBeenCalled();
    await expect(args.onSaveWithoutEmail).not.toHaveBeenCalled();
  },
};

export const NoIssuePermission: Story = {
  args: { canIssue: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.noActions)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: c.send })).not.toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: c.save })).not.toBeInTheDocument();
  },
};

export const NoSendPermission: Story = {
  args: { canSend: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("button", { name: c.send })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: c.save }));
    await expect(args.onSaveWithoutEmail).toHaveBeenCalledOnce();
    await expect(args.onSend).not.toHaveBeenCalled();
  },
};

export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("textbox", { name: /Delivery email/ })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: c.send })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: c.save })).toBeDisabled();
    await expect(canvas.getByText(c.pending)).toBeVisible();
    await expect(args.onSend).not.toHaveBeenCalled();
  },
};

export const Loading: Story = {
  args: { state: { kind: "loading" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.loading)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: c.send })).not.toBeInTheDocument();
  },
};
export const AccessUnavailable: Story = {
  args: { state: { kind: "unavailable" } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.unavailable)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: c.send })).not.toBeInTheDocument();
    await expect(args.onSaveWithoutEmail).not.toHaveBeenCalled();
  },
};
export const LoadError: Story = {
  args: { state: { kind: "error", message: c.stories.loadError }, onRetry: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.stories.loadError)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: c.retry }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};
export const ActionError: Story = {
  args: { error: c.stories.error },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(c.stories.error)).toBeVisible();
  },
};
export const MissingHandlers: Story = {
  args: { onSend: undefined, onSaveWithoutEmail: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.actionUnavailable)).toBeVisible();
    await expect(canvas.getByRole("button", { name: c.send })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: c.save })).toBeDisabled();
  },
};
