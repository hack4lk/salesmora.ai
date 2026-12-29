import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, userEvent, within } from "storybook/test";
import { invoiceBusinessProfileIssue } from "@salesmora/domain";
import { invoiceDeliveryReviewData as delivery } from "../invoice-delivery-review/invoice-delivery-review.data";
import { invoicePaperDraftFixture, invoicePaperFixture, invoicePaperIssuedFixture, invoicePaperData as paper } from "../invoice-paper/invoice-paper.data";
import { InvoiceReviewPage, type InvoiceReviewPageProps } from "./invoice-review-page";
import { invoiceReviewPageData as c } from "./invoice-review-page.data";
import { invoiceCustomerResponseData as responseCopy } from "../invoice-customer-response/invoice-customer-response.data";
import { invoicePreviewPageData as previewCopy } from "../invoice-preview-page/invoice-preview-page.data";

function ReviewStory(props: InvoiceReviewPageProps) {
  const [email, setEmail] = useState(props.email);
  const [squareSelected, setSquareSelected] = useState(props.squareCheckoutSelected);
  const [paymentLink, setPaymentLink] = useState(props.manualPaymentLink);
  const [customerResponse, setCustomerResponse] = useState(props.customerResponse);
  return <InvoiceReviewPage {...props} customerResponse={customerResponse} squareCheckoutSelected={squareSelected}
    manualPaymentLink={paymentLink}
    onManualPaymentLinkChange={props.onManualPaymentLinkChange ? value => {
      setPaymentLink(value);
      props.onManualPaymentLinkChange?.(value);
    } : undefined}
    onSquareCheckoutChange={props.onSquareCheckoutChange ? selected => {
      setSquareSelected(selected);
      props.onSquareCheckoutChange?.(selected);
    } : undefined}
    onRespond={props.onRespond ? async request => {
      await props.onRespond?.(request);
      setCustomerResponse(request.decision === "declined"
        ? { status: "declined", reason: request.reason, respondedAt: "2026-11-29T00:00:00.000Z" }
        : { status: "accepted", reason: "", respondedAt: "2026-11-29T00:00:00.000Z" });
    } : undefined} email={email} onEmailChange={props.onEmailChange ? next => {
    setEmail(next);
    props.onEmailChange?.(next);
  } : undefined} />;
}

const meta = {
  title: "Invoices/InvoiceReviewPage",
  component: InvoiceReviewPage,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto max-w-6xl bg-canvas p-4 sm:p-8 print:max-w-none print:bg-paper print:p-0">
    <p className="m-0 mb-4 text-sm text-muted print:hidden">{c.stories.notice}</p><Story />
  </main>],
  args: {
    invoiceId: "00000000-0000-4000-8000-000000000148",
    state: { kind: "draft", source: invoicePaperDraftFixture },
    email: c.stories.email, canIssue: true, canSend: true, reviewReady: true,
    onEmailChange: fn(), onSaveWithoutEmail: fn(), onSend: fn(), onBack: fn(),
  },
  render: args => <ReviewStory {...args} />,
} satisfies Meta<typeof InvoiceReviewPage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Draft: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("navigation", { name: c.progress })).toBeVisible();
    await expect(canvas.getByText(paper.draft)).toBeVisible();
    await expect(canvas.getByRole("img", { name: `${invoicePaperFixture.business.name} logo` })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: delivery.save }));
    await expect(args.onSaveWithoutEmail).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: delivery.send }));
    await expect(args.onSend).toHaveBeenCalledWith(c.stories.email);
    await expect(canvas.getByText(paper.draft)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: c.back }));
    await expect(args.onBack).toHaveBeenCalledOnce();
    canvas.getByRole("heading", { name: c.title }).scrollIntoView();
  },
};
export const MissingBusinessProfile: Story = {
  args: { state: { kind: "incomplete", issues: ["Choose a due date.", invoiceBusinessProfileIssue] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const issue = canvas.getByText(invoiceBusinessProfileIssue);
    await expect(within(issue).getByRole("link", { name: c.openBusinessSettings })).toHaveAttribute("href", "/settings/estimates");
    await expect(within(canvas.getByText("Choose a due date.")).queryByRole("link")).not.toBeInTheDocument();
  },
};

export const SquarePaymentChoice: Story = {
  args: { onSquareCheckoutChange: fn(), onManualPaymentLinkChange: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const square = canvas.getByRole("radio", { name: c.square.option });
    const link = canvas.getByRole("textbox", { name: "Payment link (optional)" });
    const url = "https://payments.example.test/new-invoice";
    await expect(canvas.getByRole("radio", { name: c.square.pasteLink })).toBeChecked();
    await userEvent.clear(link);
    await userEvent.type(link, url);
    await expect(args.onManualPaymentLinkChange).toHaveBeenLastCalledWith(url);
    await userEvent.click(square);
    await expect(link).not.toBeInTheDocument();
    await expect(square).toBeChecked();
    await expect(args.onSquareCheckoutChange).toHaveBeenCalledWith(true);
    await expect(canvas.getByRole("heading", { name: c.square.title, level: 2 })).toBeVisible();
    await expect(canvas.queryByRole("link", { name: /Pay invoice/i })).toBeNull();
    await userEvent.click(canvas.getByRole("radio", { name: c.square.pasteLink }));
    await expect(canvas.getByRole("textbox", { name: "Payment link (optional)" })).toHaveValue(url);
    await userEvent.click(canvas.getByRole("button", { name: delivery.save }));
    await expect(args.onSaveWithoutEmail).toHaveBeenCalledOnce();
  },
};

export const SquarePaymentPreparing: Story = {
  args: { state: { kind: "issued", source: invoicePaperIssuedFixture, delivery: "not-sent" }, squareCheckoutStatus: "queued" },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(c.square.statuses.queued)).toBeVisible();
  },
};

export const InvalidEmail: Story = {
  args: { email: "" },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: delivery.send })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: delivery.save }));
    await expect(args.onSaveWithoutEmail).toHaveBeenCalledOnce();
    fireEvent.change(canvas.getByRole("textbox", { name: /Delivery email/ }), { target: { value: "review@example.test" } });
    await userEvent.click(canvas.getByRole("button", { name: delivery.send }));
    await expect(args.onSend).toHaveBeenCalledWith("review@example.test");
  },
};
export const Issued: Story = {
  args: { state: { kind: "issued", source: invoicePaperIssuedFixture, delivery: "not-sent" }, canIssue: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(invoicePaperIssuedFixture.number)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: delivery.save })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: delivery.send }));
    await expect(args.onSend).toHaveBeenCalledWith(c.stories.email);
  },
};
export const PendingLocksActionsMenu: Story = {
  args: { state: { kind: "issued", source: invoicePaperIssuedFixture, delivery: "not-sent" },
    pending: true, onPreview: fn(), onVoid: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: /^Actions for/ })).toBeDisabled();
    await expect(canvas.queryByRole("button", { name: previewCopy.void })).not.toBeInTheDocument();
    await expect(args.onVoid).not.toHaveBeenCalled();
  },
};
export const AcceptedCustomerResponse: Story = {
  args: { state: { kind: "issued", source: invoicePaperIssuedFixture, delivery: "not-sent" },
    customerResponse: { status: "accepted", respondedAt: "2026-11-29T00:00:00.000Z", reason: "" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Accepted")).toBeVisible();
    await expect(canvas.getByText(responseCopy.staff.accepted)).toBeVisible();
    await expect(canvas.getByText(invoicePaperIssuedFixture.number)).toBeVisible();
  },
};
export const DeclinedCustomerResponse: Story = {
  args: { state: { kind: "issued", source: invoicePaperIssuedFixture, delivery: "sent" },
    customerResponse: { status: "declined", respondedAt: "2026-11-29T00:00:00.000Z", reason: "Please review the scope." } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Declined")).toBeVisible();
    await expect(canvas.getByText("Please review the scope.")).toBeVisible();
    await expect(canvas.getByText(responseCopy.staff.declined)).toBeVisible();
  },
};
export const StaffCanRecordCustomerResponse: Story = {
  args: { state: { kind: "issued", source: invoicePaperIssuedFixture, delivery: "not-sent" },
    customerResponse: { status: "awaiting", respondedAt: null, reason: "" },
    canRecordResponse: true, onRespond: fn(async () => {}) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: responseCopy.staff.decline }));
    const confirmation = within(await within(document.body).findByRole("alertdialog"));
    await userEvent.type(confirmation.getByLabelText(responseCopy.reason), "Please review the scope.");
    await userEvent.click(confirmation.getByRole("button", { name: responseCopy.confirmDecline }));
    await expect(args.onRespond).toHaveBeenCalledWith({ decision: "declined", reason: "Please review the scope." });
    await expect(canvas.getByText(responseCopy.staff.declined)).toBeVisible();
    await expect(canvas.getByText(invoicePaperIssuedFixture.number)).toBeVisible();
    await expect(canvas.getByText(delivery.delivery["not-sent"].label)).toBeVisible();
  },
};
export const StaffAwaitingCustomerResponse: Story = {
  ...StaffCanRecordCustomerResponse,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: responseCopy.staff.accept })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: responseCopy.staff.decline })).toBeEnabled();
    await expect(canvas.getByText(responseCopy.statuses.awaiting)).toBeVisible();
  },
};
export const Queued: Story = {
  args: { state: { kind: "issued", source: invoicePaperIssuedFixture, delivery: "queued" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(delivery.delivery.queued.description)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: delivery.send })).not.toBeInTheDocument();
  },
};
export const Sent: Story = {
  args: { state: { kind: "issued", source: invoicePaperIssuedFixture, delivery: "sent" } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(delivery.delivery.sent.description)).toBeVisible();
    await expect(canvas.getByText(c.publicLinkPolicy)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: delivery.resend }));
    await expect(args.onSend).toHaveBeenCalledWith(c.stories.email);
  },
};
export const Failed: Story = {
  args: { state: { kind: "issued", source: invoicePaperIssuedFixture, delivery: "failed" } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(delivery.delivery.failed.description)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: delivery.retryDelivery }));
    await expect(args.onSend).toHaveBeenCalledOnce();
  },
};
export const IncompleteAmounts: Story = {
  args: { state: { kind: "draft", source: { state: "draft", content: { ...invoicePaperFixture,
    items: [{ ...invoicePaperFixture.items[0], quantity: "" }] } } } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: delivery.send })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: delivery.save })).toBeDisabled();
    await expect(canvas.getByText(delivery.reviewUnavailable)).toBeVisible();
    await expect(args.onSend).not.toHaveBeenCalled();
  },
};
export const InconsistentIssued: Story = {
  args: { state: { kind: "issued", source: { ...invoicePaperIssuedFixture,
    amounts: { ...invoicePaperIssuedFixture.amounts, totalCents: 1 } }, delivery: "not-sent" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(paper.invalidIssued)).toBeVisible();
    await expect(canvas.getByRole("button", { name: delivery.send })).toBeDisabled();
  },
};
export const ChangedReview: Story = {
  args: { reviewReady: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(delivery.reviewUnavailable)).toBeVisible();
    await expect(canvas.getByRole("button", { name: delivery.save })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: delivery.send })).toBeDisabled();
  },
};
export const UnsafePaymentLink: Story = {
  args: { state: { kind: "draft", source: { state: "draft", content: { ...invoicePaperFixture, paymentLink: "javascript:alert(1)" } } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: delivery.save })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: delivery.send })).toBeDisabled();
    await expect(canvas.queryByRole("link", { name: /Pay invoice/ })).not.toBeInTheDocument();
  },
};
export const InvalidDate: Story = {
  args: { state: { kind: "draft", source: { state: "draft", content: { ...invoicePaperFixture, dueDate: "2026-02-30" } } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(paper.invalidDate)).toBeVisible();
    await expect(canvas.getByRole("button", { name: delivery.save })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: delivery.send })).toBeDisabled();
  },
};
export const NoPermission: Story = {
  args: { canIssue: false, canSend: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("button", { name: delivery.save })).not.toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: delivery.send })).not.toBeInTheDocument();
  },
};
export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: delivery.save })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: delivery.send })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: c.back })).toBeDisabled();
  },
};
export const Loading: Story = { args: { state: { kind: "loading" } } };
export const Unavailable: Story = {
  args: { state: { kind: "unavailable" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.unavailable)).toBeVisible();
    await expect(canvas.queryByRole("article")).not.toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: delivery.send })).not.toBeInTheDocument();
  },
};
export const LoadError: Story = {
  args: { state: { kind: "error" }, onRetry: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.failed)).toBeVisible();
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
