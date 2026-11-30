import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { InvoiceDetailsCard } from "../invoice-details-card/invoice-details-card";
import { invoiceDetailsCardStoryData as details } from "../invoice-details-card/invoice-details-card.data";
import { InvoiceCreationFlow } from "./invoice-creation-flow";
import { invoiceCreationFlowData as c, invoiceCreationFlowStoryData as fixture } from "./invoice-creation-flow.data";

const meta = {
  title: "Invoices/InvoiceCreationFlow",
  component: InvoiceCreationFlow,
  tags: ["!dev"],
  args: {
    children: <InvoiceDetailsCard value={details.value} number={null} members={details.members} canEdit onChange={fn()} />,
    onBack: fn(),
    onContinue: fn(),
    onSaveDraft: fn(),
  },
  decorators: [Story => <main className="mx-auto min-h-screen w-full max-w-4xl bg-canvas p-4 sm:p-8">
    <p className="mb-6 mt-0 text-sm leading-6 text-muted">{fixture.notice}</p><Story />
  </main>],
} satisfies Meta<typeof InvoiceCreationFlow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Details: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: c.steps.details.title })).toBeVisible();
    const progress = within(canvas.getByRole("navigation", { name: c.progress }));
    await expect(progress.getByRole("button", { name: "1. Details" }).closest("li")).toHaveAttribute("aria-current", "step");
    await expect(progress.getByRole("button", { name: "2. Review" })).toBeDisabled();
    await expect(progress.getByRole("button", { name: "3. Send" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: c.continue.details }));
    await expect(args.onContinue).toHaveBeenCalledOnce();
    await expect(args.onSaveDraft).not.toHaveBeenCalled();
  },
};

export const BackToSelection: Story = {
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: c.backSelection }));
    await expect(args.onBack).toHaveBeenCalledOnce();
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const SaveDraft: Story = {
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: c.save }));
    await expect(args.onSaveDraft).toHaveBeenCalledOnce();
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const NoSaveGrant: Story = {
  args: { onSaveDraft: undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("button", { name: c.save })).not.toBeInTheDocument();
  },
};

export const ContinueDisabled: Story = {
  args: { continueDisabled: true },
  play: async ({ canvasElement, args }) => {
    await expect(within(canvasElement).getByRole("button", { name: c.continue.details })).toBeDisabled();
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("textbox", { name: /^Invoice name/ })).toBeDisabled();
    for (const label of [c.backSelection, c.save, c.pending]) await expect(canvas.getByRole("button", { name: label })).toBeDisabled();
    await expect(args.onBack).not.toHaveBeenCalled();
    await expect(args.onSaveDraft).not.toHaveBeenCalled();
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const HostError: Story = {
  args: {
    error: fixture.error,
    children: <InvoiceDetailsCard value={details.value} number={null} members={details.members}
      canEdit onChange={fn()} errors={{ name: details.error }} />,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent(fixture.error);
    await expect(canvas.getByRole("textbox", { name: /^Invoice name/ })).toHaveFocus();
  },
};
