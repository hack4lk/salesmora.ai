import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, within } from "storybook/test";
import type { PublicInvoiceRead } from "@salesmora/contracts";
import {
  publicInvoiceFixture as unpaid,
  publicInvoiceViewData as view,
  publicInvoiceZeroTotalFixture as noPayment,
} from "../public-invoice-view/public-invoice-view.data";
import { PublicInvoicePage, type PublicInvoiceLoader } from "./public-invoice-page";
import { publicInvoicePageData as c } from "./public-invoice-page.data";

const loadUnpaid: PublicInvoiceLoader = async () => unpaid;
const meta = {
  title: "Invoices/PublicInvoicePage",
  component: PublicInvoicePage,
  parameters: { layout: "fullscreen" },
  args: { token: c.stories.token, load: fn(loadUnpaid) },
  decorators: [Story => <div className="min-h-screen min-w-0 bg-canvas p-4 sm:p-8 print:min-h-0 print:bg-paper print:p-0">
    <p className="mx-auto mb-6 max-w-6xl text-sm text-muted print:hidden">{c.stories.notice}</p><Story />
  </div>],
} satisfies Meta<typeof PublicInvoicePage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Unpaid: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("main", { name: view.region })).toBeVisible();
    await expect(canvas.getByRole("article")).toBeVisible();
    await expect(canvas.getByText(view.statuses.unpaid)).toBeVisible();
    await expect(args.load).toHaveBeenCalledWith(c.stories.token, expect.any(AbortSignal));
    await expect(canvasElement.innerHTML).not.toContain(c.stories.token);
  },
};

const loadPaid: PublicInvoiceLoader = async () => ({ ...unpaid, paymentStatus: "paid" });
export const Paid: Story = {
  args: { load: fn(loadPaid) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(view.statuses.paid)).toBeVisible();
    await expect(canvas.queryByRole("link", { name: /Open payment link/ })).not.toBeInTheDocument();
  },
};

const loadNoPayment: PublicInvoiceLoader = async () => noPayment;
export const NoPaymentRequired: Story = {
  args: { load: fn(loadNoPayment) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(view.statuses["no-payment-required"])).toBeVisible();
    await expect(canvas.queryByRole("link", { name: /Open payment link/ })).not.toBeInTheDocument();
  },
};

const loadPending: PublicInvoiceLoader = () => new Promise(() => {});
export const Loading: Story = {
  args: { load: fn(loadPending) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("status")).toHaveTextContent(view.loading);
    await expect(canvas.queryByRole("article")).not.toBeInTheDocument();
  },
};

const loadUnavailable: PublicInvoiceLoader = async () => ({ state: "unavailable" });
export const Unavailable: Story = {
  args: { load: fn(loadUnavailable) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: view.unavailableTitle })).toBeVisible();
    await expect(canvas.queryByRole("article")).not.toBeInTheDocument();
  },
};

const loadFailure: PublicInvoiceLoader = async () => {
  throw new Error(c.stories.error);
};
export const LoadError: Story = {
  args: { load: fn(loadFailure) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: view.errorTitle })).toBeVisible();
    await expect(canvasElement).not.toHaveTextContent(c.stories.error);
    await expect(canvas.queryByRole("article")).not.toBeInTheDocument();
  },
};

const invoiceId = "00000000-0000-4000-8000-000000000148", snapshotHash = "a".repeat(64);
const { state: _paperState, ...paper } = unpaid.paper;
const initial: Extract<PublicInvoiceRead, { state: "ready" }> = {
  state: "ready", invoiceId, snapshotHash, paymentStatus: "unpaid",
  customerResponse: { status: "awaiting", respondedAt: null, reason: "" },
  paper: { ...paper, amounts: { ...paper.amounts, lineAmountsCents: [...paper.amounts.lineAmountsCents] },
    content: { ...paper.content, paymentLink: "https://example.test/invoice-payment",
    items: paper.content.items.map(item => ({ ...item, unit: item.unit ?? "" })),
    business: { ...paper.content.business, logoPath: null } } },
};
const requests = fn();
function mockInvoice(source: PublicInvoiceRead) {
  requests.mockClear();
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), location.origin);
    if (url.pathname.startsWith(`/api/public/invoices/${c.stories.token}`)) {
      requests({ path: url.pathname, method: init?.method ?? "GET" });
      if (url.pathname === `/api/public/invoices/${c.stories.token}` && (!init?.method || init.method === "GET")) {
        return Response.json(source);
      }
      throw new Error("The customer invoice page must not submit a response.");
    }
    return original(input, init);
  };
  return () => { globalThis.fetch = original; };
}
async function paymentOnly({ canvasElement }: { canvasElement: HTMLElement }) {
  const canvas = within(canvasElement);
  const status = await canvas.findByRole("complementary", { name: view.statusRegion });
  await expect(within(status).getAllByRole("heading")[0]).toHaveTextContent(view.paymentStatus);
  await expect(status.getBoundingClientRect().bottom).toBeLessThanOrEqual(canvas.getByRole("article").getBoundingClientRect().top);
  await expect(canvas.getByText(view.statuses.unpaid)).toBeVisible();
  await expect(canvas.queryByRole("button")).not.toBeInTheDocument();
  await expect(canvasElement).not.toHaveTextContent(/accept|decline|customer response|awaiting response|PRIVATE_RESPONSE_REASON/i);
  await expect(requests).toHaveBeenCalledWith({ path: `/api/public/invoices/${c.stories.token}`, method: "GET" });
  await expect(requests.mock.calls.every(([request]) => request.method === "GET")).toBe(true);
}
export const PaymentOnlyCustomerPage: Story = {
  args: { load: undefined }, beforeEach: () => mockInvoice(initial),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await paymentOnly({ canvasElement });
    await expect(canvas.getByRole("link", { name: /Open payment link/ })).toHaveAttribute("href", initial.paper.content.paymentLink);
  },
};
export const RecordedAcceptanceIsNotDisplayed: Story = {
  args: { load: undefined },
  beforeEach: () => mockInvoice({ ...initial, customerResponse: { status: "accepted", respondedAt: "2026-11-29T00:00:00.000Z", reason: "" } }),
  play: paymentOnly,
};
export const RecordedDeclineIsNotDisplayed: Story = {
  args: { load: undefined },
  beforeEach: () => mockInvoice({ ...initial,
    customerResponse: { status: "declined", respondedAt: "2026-11-29T00:00:00.000Z", reason: "PRIVATE_RESPONSE_REASON" },
    paper: { ...initial.paper, content: { ...initial.paper.content, paymentLink: undefined } },
  }),
  play: async ({ canvasElement }) => {
    await paymentOnly({ canvasElement });
    const canvas = within(canvasElement);
    await expect(canvas.getByText(view.noPaymentLink)).toBeVisible();
  },
};
export const BrowserPaymentRehearsal: Story = { args: { load: undefined } };
