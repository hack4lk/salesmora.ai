import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, userEvent, within } from "storybook/test";
import {
  publicInvoiceFixture as unpaid,
  publicInvoiceViewData as c,
  publicInvoiceZeroTotalFixture as noPayment,
} from "./public-invoice-view.data";
import { PublicInvoiceView } from "./public-invoice-view";
import type { PublicInvoiceSource } from "./public-invoice-view.preview";

const privateSource: PublicInvoiceSource = {
  ...unpaid,
  paper: {
    ...unpaid.paper,
    content: Object.assign({}, unpaid.paper.content, {
      internalNotes: c.stories.private,
      ownerId: c.stories.private,
    }),
  },
};

const meta = {
  title: "Invoices/PublicInvoiceView",
  component: PublicInvoiceView,
  parameters: { layout: "fullscreen" },
  args: { source: unpaid },
  decorators: [Story => <div className="min-h-screen min-w-0 bg-canvas p-4 sm:p-8 print:min-h-0 print:bg-paper print:p-0">
    <p className="mx-auto mb-6 max-w-6xl text-sm text-muted print:hidden">{c.stories.notice}</p><Story />
  </div>],
} satisfies Meta<typeof PublicInvoiceView>;
export default meta;
type Story = StoryObj<typeof meta>;

async function noInvoiceDetails({ canvasElement }: { canvasElement: HTMLElement }) {
  const canvas = within(canvasElement);
  await expect(canvas.queryByRole("article")).not.toBeInTheDocument();
  await expect(canvas.queryByText(c.stories.business)).not.toBeInTheDocument();
  await expect(canvas.queryByText(c.stories.recipient)).not.toBeInTheDocument();
  await expect(canvas.queryByText("$1,000.00")).not.toBeInTheDocument();
  await expect(canvasElement.querySelectorAll("a, input, textarea, form")).toHaveLength(0);
}

export const Unpaid: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("main", { name: c.region })).toBeVisible();
    await expect(canvas.getByRole("article")).toBeVisible();
    await expect(canvas.getByRole("heading", { name: c.paymentStatus })).toBeVisible();
    await expect(canvas.getByText(c.statuses.unpaid)).toBeVisible();
    await expect(canvas.getByText(c.messages.unpaid(c.stories.dueDate))).toBeVisible();
    await expect(canvas.getByRole("link", { name: `${c.payment.action} — ${c.payment.external}` })).toHaveAttribute("href", unpaid.paper.content.paymentLink);
    await expect(canvas.getByRole("link", { name: `${c.payment.action} — ${c.payment.external}` })).toHaveAttribute("rel", "noopener noreferrer");
    await expect(canvas.getByRole("link", { name: `${c.payment.action} — ${c.payment.external}` })).toHaveAttribute("referrerPolicy", "no-referrer");
    await expect(canvasElement.querySelectorAll("a[href*=\"/api/\"]")).toHaveLength(0);
    const paymentAction = canvas.getByRole("link", { name: `${c.payment.action} — ${c.payment.external}` });
    await userEvent.tab();
    await expect(paymentAction).toHaveFocus();
    await expect(getComputedStyle(paymentAction).outlineWidth).toBe("3px");
  },
};

export const SquareCheckout: Story = {
  args: { source: { ...unpaid, squarePaymentUrl: "https://squareupsandbox.com/pay-invoice/example",
    paper: { ...unpaid.paper, content: { ...unpaid.paper.content, paymentLink: undefined } } } },
  play: async ({ canvasElement }) => {
    const action = within(canvasElement).getByRole("link", { name: /Pay with Square/ });
    await expect(action).toHaveAttribute("href", "https://squareupsandbox.com/pay-invoice/example");
    await expect(action).toHaveAttribute("rel", "noopener noreferrer");
  },
};

export const SquareProductionCheckout: Story = {
  args: { source: { ...unpaid, squarePaymentUrl: "https://squareup.com/pay-invoice/example",
    paper: { ...unpaid.paper, content: { ...unpaid.paper.content, paymentLink: undefined } } } },
  play: async ({ canvasElement }) => {
    const action = within(canvasElement).getByRole("link", { name: /Pay with Square/ });
    await expect(action).toHaveAttribute("href", "https://squareup.com/pay-invoice/example");
  },
};

export const OverdueRemainsPayable: Story = {
  args: {
    source: {
      ...unpaid,
      paymentStatus: "overdue",
      paper: { ...unpaid.paper, content: { ...unpaid.paper.content, dueDate: "2026-10-31" } },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.statuses.overdue)).toBeVisible();
    await expect(canvas.getByText(c.messages.overdue)).toBeVisible();
    await expect(canvas.getByRole("link", { name: `${c.payment.action} — ${c.payment.external}` })).toBeVisible();
  },
};

export const PaidHasNoPaymentAction: Story = {
  args: { source: { ...unpaid, paymentStatus: "paid" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.statuses.paid)).toBeVisible();
    await expect(canvas.getByText(c.messages.paid)).toBeVisible();
    await expect(canvas.queryByRole("link", { name: `${c.payment.action} — ${c.payment.external}` })).not.toBeInTheDocument();
    await expect(canvasElement.querySelectorAll("a")).toHaveLength(0);
  },
};

export const NoPaymentRequired: Story = {
  args: { source: noPayment },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.statuses["no-payment-required"])).toBeVisible();
    await expect(canvas.getByText(c.messages["no-payment-required"])).toBeVisible();
    await expect(canvas.queryByRole("link", { name: `${c.payment.action} — ${c.payment.external}` })).not.toBeInTheDocument();
    await expect(canvasElement.querySelectorAll("a")).toHaveLength(0);
    await expect(canvas.getByRole("article")).toHaveTextContent("$0.00");
  },
};

export const NoOnlinePaymentLink: Story = {
  args: {
    source: {
      ...unpaid,
      paper: { ...unpaid.paper, content: { ...unpaid.paper.content, paymentLink: "" } },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.noPaymentLink)).toBeVisible();
    await expect(canvas.queryByRole("link", { name: `${c.payment.action} — ${c.payment.external}` })).not.toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: { source: { state: "loading" } },
  play: async (context) => {
    await noInvoiceDetails(context);
    await expect(within(context.canvasElement).getByRole("status")).toHaveTextContent(c.loading);
  },
};

export const TemporaryError: Story = {
  args: { source: { state: "error" } },
  play: async (context) => {
    await noInvoiceDetails(context);
    await expect(within(context.canvasElement).getByRole("heading", { name: c.errorTitle })).toBeVisible();
  },
};

export const Unavailable: Story = {
  args: { source: { state: "unavailable" } },
  play: async (context) => {
    await noInvoiceDetails(context);
    await expect(within(context.canvasElement).getByRole("heading", { name: c.unavailableTitle })).toBeVisible();
  },
};

export const VoidedOrRevoked: Story = { ...Unavailable };

export const InvalidInvoiceSnapshot: Story = {
  args: {
    source: {
      ...unpaid,
      paper: { ...unpaid.paper, amounts: { ...unpaid.paper.amounts, totalCents: 1 } },
    },
  },
  play: async (context) => {
    await noInvoiceDetails(context);
    await expect(within(context.canvasElement).getByRole("heading", { name: c.unavailableTitle })).toBeVisible();
  },
};

export const InvalidStatusForZeroTotal: Story = {
  args: { source: { ...noPayment, paymentStatus: "unpaid" } },
  play: async (context) => {
    await noInvoiceDetails(context);
    await expect(within(context.canvasElement).getByRole("heading", { name: c.unavailableTitle })).toBeVisible();
  },
};

export const InvalidPaymentLink: Story = {
  args: {
    source: {
      ...unpaid,
      paper: { ...unpaid.paper, content: { ...unpaid.paper.content, paymentLink: "javascript:alert(1)" } },
    },
  },
  play: async (context) => {
    await noInvoiceDetails(context);
    await expect(within(context.canvasElement).getByRole("heading", { name: c.unavailableTitle })).toBeVisible();
  },
};

export const PrivacyBoundary: Story = {
  args: { source: privateSource },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).not.toHaveTextContent(c.stories.private);
    await expect(canvasElement.innerHTML).not.toContain(c.stories.private);
  },
};

export const PrivacyMetadata: Story = {
  play: async ({ canvasElement }) => {
    const head = canvasElement.ownerDocument.head;
    await expect(head.querySelector('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
    await expect(head.querySelector('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  },
};

export const Mobile: Story = { globals: { viewport: { value: "mobile1", isRotated: false } } };
export const Tablet: Story = { globals: { viewport: { value: "tablet", isRotated: false } } };

export const PaymentInformationWithoutResponseControls: Story = {
  args: { source: { ...unpaid, customerResponse: { status: "awaiting", respondedAt: null, reason: "" } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const status = canvas.getByRole("complementary", { name: c.statusRegion });
    await expect(within(status).getAllByRole("heading")[0]).toHaveTextContent(c.paymentStatus);
    await expect(status.getBoundingClientRect().bottom).toBeLessThanOrEqual(canvas.getByRole("article").getBoundingClientRect().top);
    await expect(canvas.getByRole("link", { name: `${c.payment.action} — ${c.payment.external}` })).toBeVisible();
    await expect(canvas.queryByRole("button")).not.toBeInTheDocument();
    await expect(canvasElement).not.toHaveTextContent(/accept|decline|customer response|awaiting response/i);
  },
};
