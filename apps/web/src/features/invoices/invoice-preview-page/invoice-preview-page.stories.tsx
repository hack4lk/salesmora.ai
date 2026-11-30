import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { estimatePreviewPaperData as printCopy } from "../../estimates/estimate-preview-paper/estimate-preview-paper.data";
import { invoicePaperDraftFixture, invoicePaperIssuedFixture, invoicePaperData as paperCopy } from "../invoice-paper/invoice-paper.data";
import { InvoicePreviewPage } from "./invoice-preview-page";
import { invoicePreviewPageData as c } from "./invoice-preview-page.data";

const retryPrint = fn(async () => {});
const meta = {
  title: "Invoices/InvoicePreviewPage",
  component: InvoicePreviewPage,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="min-h-screen min-w-0 bg-canvas p-4 sm:p-8 print:bg-paper print:p-0"><Story /></main>],
  args: { source: invoicePaperDraftFixture, backHref: "/invoices/00000000-0000-4000-8000-000000000002", onPrint: fn(async () => {}) },
} satisfies Meta<typeof InvoicePreviewPage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const SavedDraft: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("link", { name: c.backToEdit })).toHaveAttribute("href", args.backHref);
    await expect(canvas.getByText(paperCopy.draft)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: printCopy.print }));
    await expect(args.onPrint).toHaveBeenCalledOnce();
  },
};
export const IssuedInvoice: Story = {
  args: { source: invoicePaperIssuedFixture, backHref: "/invoices/00000000-0000-4000-8000-000000000002/review" },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("link", { name: c.backToInvoice })).toHaveAttribute("href", args.backHref);
    await expect(canvas.getByText(invoicePaperIssuedFixture.number)).toBeVisible();
    await expect(canvas.queryByText(paperCopy.draft)).not.toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: c.void })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: printCopy.print }));
    await expect(args.onPrint).toHaveBeenCalledOnce();
  },
};
export const IncompleteSavedDraft: Story = {
  args: { source: { state: "draft", content: { ...invoicePaperDraftFixture.content, items: [], issueDate: "", dueDate: "" } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(paperCopy.draft)).toBeVisible();
    await expect(canvas.getByText(paperCopy.noItems)).toBeVisible();
    await expect(canvas.getByRole("button", { name: printCopy.print })).toBeEnabled();
  },
};
export const PrintFailureAndRetry: Story = {
  args: { onPrint: retryPrint },
  beforeEach: () => { retryPrint.mockReset().mockRejectedValueOnce(new Error("Print failed")).mockResolvedValue(undefined); },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: printCopy.print }));
    await expect(await canvas.findByText(printCopy.printFailed)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: printCopy.print }));
    await expect(args.onPrint).toHaveBeenCalledTimes(2);
    await expect(canvas.queryByText(printCopy.printFailed)).not.toBeInTheDocument();
  },
};
export const PrintingLocksRepeatClicks: Story = {
  args: { onPrint: fn(() => new Promise<void>(() => {})) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: printCopy.print }));
    const button = canvas.getByRole("button", { name: printCopy.printing });
    await expect(button).toBeDisabled();
    await userEvent.click(button);
    await expect(args.onPrint).toHaveBeenCalledOnce();
  },
};
export const InvalidIssuedPaper: Story = {
  args: { source: { ...invoicePaperIssuedFixture, amounts: { ...invoicePaperIssuedFixture.amounts, totalCents: 1 } } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: printCopy.print })).toBeDisabled();
    await expect(canvas.getByText(paperCopy.invalidIssued)).toBeVisible();
    await expect(args.onPrint).not.toHaveBeenCalled();
  },
};
export const Unavailable: Story = {
  args: { source: { state: "unavailable" } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: printCopy.print })).toBeDisabled();
  },
};
