import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, within } from "storybook/test";
import { InvoicePaper } from "./invoice-paper";
import { invoicePaperData as c, invoicePaperDraftFixture, invoicePaperFixture as d, invoicePaperIssuedFixture } from "./invoice-paper.data";

const meta = {
  title: "Invoices/InvoicePaper",
  component: InvoicePaper,
  parameters: { layout: "fullscreen" },
  args: { source: invoicePaperDraftFixture },
  decorators: [Story => <main className="min-h-screen min-w-0 bg-canvas p-4 sm:p-8 print:min-h-0 print:bg-paper print:p-0">
    <p className="mx-auto mb-6 max-w-letter text-sm text-muted print:hidden">{c.stories.notice}</p><Story />
  </main>],
} satisfies Meta<typeof InvoicePaper>;
export default meta;
type Story = StoryObj<typeof meta>;
const contentWithPrivateNotes = { ...d, internalNotes: c.stories.private };

export const Draft: Story = {
  play: async ({ canvasElement }) => {
    const paper = within(within(canvasElement).getByRole("article"));
    await expect(paper.getByText(c.draft)).toBeVisible();
    await expect(paper.getByText(c.assignedOnIssue)).toBeVisible();
    await expect(paper.getByRole("img", { name: `${d.business.name} logo` })).toBeVisible();
    await expect(paper.getByText(d.business.phone)).toBeVisible();
    await expect(paper.getByText(d.business.email)).toBeVisible();
    await expect(paper.getByText(d.business.licenseLine)).toBeVisible();
    await expect(paper.getByText(d.recipientEmail)).toBeVisible();
    await expect(paper.getAllByText(c.unit(d.items[0].unit ?? "")).length).toBe(2);
    await expect(paper.getAllByText("$1,000.00").length).toBeGreaterThan(0);
    await expect(paper.queryByText("-$0.00")).not.toBeInTheDocument();
    await expect(paper.getByRole("link", { name: /Pay invoice/ })).toHaveAttribute("href", d.paymentLink);
  },
};
export const Issued: Story = {
  args: { source: invoicePaperIssuedFixture },
  play: async ({ canvasElement }) => {
    const paper = within(within(canvasElement).getByRole("article"));
    await expect(paper.getByText(invoicePaperIssuedFixture.number)).toBeVisible();
    await expect(paper.queryByText(c.draft)).not.toBeInTheDocument();
  },
};
export const IncompleteDraft: Story = {
  args: { source: { state: "draft", content: { ...d, dueDate: "bad", paymentLink: "",
    items: [{ ...d.items[0], quantity: "" }] } } },
  play: async ({ canvasElement }) => {
    const paper = within(within(canvasElement).getByRole("article"));
    await expect(paper.getByText(c.invalidDate)).toBeVisible();
    await expect(paper.getAllByText(c.invalidLine).length).toBe(2);
    await expect(paper.getAllByText(c.amountUnavailable).length).toBeGreaterThan(0);
    await expect(paper.queryByText("$0.00")).not.toBeInTheDocument();
  },
};
export const UnsafeLink: Story = {
  args: { source: { state: "draft", content: { ...d, paymentLink: "javascript:alert(1)" } } },
  play: async ({ canvasElement }) => {
    const paper = within(within(canvasElement).getByRole("article"));
    await expect(paper.queryByRole("link", { name: /Pay invoice/ })).not.toBeInTheDocument();
    await expect(paper.getByRole("alert")).toBeVisible();
  },
};
export const NoLogo: Story = {
  args: { source: { state: "draft", content: { ...d, business: { ...d.business, logoPath: null } } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("img")).not.toBeInTheDocument();
    await expect(canvasElement.querySelector('article header [aria-hidden="true"]')).toHaveTextContent(d.business.name[0]);
  },
};
export const UnsafeLogo: Story = {
  args: { source: { state: "draft", content: { ...d, business: { ...d.business, logoPath: "https://example.test/logo.png" } } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("img")).not.toBeInTheDocument();
    await expect(canvas.getByText(c.invalidLogo)).toBeVisible();
  },
};
export const InconsistentIssued: Story = {
  args: { source: { ...invoicePaperIssuedFixture, amounts: { ...invoicePaperIssuedFixture.amounts, totalCents: 1 } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.invalidIssued)).toBeVisible();
    await expect(canvas.queryByRole("article")).not.toBeInTheDocument();
  },
};
export const Loading: Story = { args: { source: { state: "loading" } } };
export const Unavailable: Story = { args: { source: { state: "unavailable" } } };
export const Error: Story = { args: { source: { state: "error" } } };
export const PrivateFieldsExcluded: Story = {
  args: { source: { state: "draft", content: contentWithPrivateNotes } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByText(c.stories.private)).not.toBeInTheDocument();
  },
};
export const LongContent: Story = {
  args: { source: { state: "draft", content: { ...d, recipientName: "X".repeat(200), scope: "S".repeat(5000),
    items: [{ ...d.items[0], description: "W".repeat(200) }] } } },
};
export const DiscountAndTax: Story = {
  args: { source: { state: "draft", content: { ...d,
    items: [{ ...d.items[0], taxable: true }], discount: { type: "percent", value: "10" }, taxRate: "5" } } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("$945.00")).toBeVisible();
  },
};
export const ManyItems: Story = {
  args: { source: { state: "draft", content: { ...d,
    items: Array.from({ length: 100 }, (_, index) => ({ ...d.items[0], description: `${d.items[0].description} ${index + 1}` })) } } },
};
