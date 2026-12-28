import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { InvoiceChangeOrderReview, type InvoiceChangeOrderReviewProps } from "./invoice-change-order-review";
import {
  confirmedChangeOrders, conversionChangeOrders, dimmer, draftChangeOrders, issuedChangeOrders, paidChangeOrders,
} from "./invoice-change-order-review.fixtures";

function ReviewStory(args: InvoiceChangeOrderReviewProps) {
  const [view, setView] = useState(args.view);
  return <InvoiceChangeOrderReview {...args} view={view}
    onChangeCoverage={args.onChangeCoverage ? (id, choice) => {
      args.onChangeCoverage?.(id, choice);
      setView(current => current.kind === "draft" ? { ...current, selections: { ...current.selections, [id]: choice } } : current);
    } : undefined}
    onConfirmCoverage={args.onConfirmCoverage ? confirmation => {
      args.onConfirmCoverage?.(confirmation);
      setView(current => current.kind === "draft" ? { ...current, confirmation } : current);
    } : undefined} />;
}

const meta = {
  title: "Invoices/Change order review",
  component: InvoiceChangeOrderReview,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto max-w-xl p-4 sm:p-8"><Story /></main>],
  render: args => <ReviewStory {...args} />,
  args: { view: conversionChangeOrders },
} satisfies Meta<typeof InvoiceChangeOrderReview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Conversion: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const amount of ["$10,000.00", "+$1,100.00", "$11,100.00"]) await expect(canvas.getByText(amount)).toBeVisible();
    await expect(canvas.queryByRole("combobox")).not.toBeInTheDocument();
  },
};

export const DraftCoverage: Story = {
  args: { view: draftChangeOrders, onChangeCoverage: fn(), onConfirmCoverage: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const confirm = canvas.getByRole("button", { name: "Confirm which changes are covered" });
    await expect(confirm).toBeDisabled();
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: /CO-01/ }), "included");
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: /CO-02/ }), "included");
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: /CO-03/ }), "separate");
    await userEvent.click(confirm);
    await expect(args.onConfirmCoverage).toHaveBeenCalledWith({
      draftVersion: 1, acceptedSetVersion: "orders-1",
      selections: { pantry: "included", backsplash: "included", lighting: "separate" },
    });
    await expect(canvas.getByRole("status")).toHaveTextContent("One order needs separate billing review.");
  },
};

export const NewAcceptance: Story = {
  args: {
    view: { ...confirmedChangeOrders, acceptedSetVersion: "orders-2", agreedTotalCents: 1_125_000, orders: [...confirmedChangeOrders.orders, dimmer] },
    onChangeCoverage: fn(), onConfirmCoverage: fn(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent("The accepted change orders changed.");
    await expect(canvas.getByRole("combobox", { name: /CO-04/ })).toHaveValue("");
    await expect(canvas.getByRole("button", { name: "Confirm which changes are covered" })).toBeDisabled();
  },
};

export const ReadOnlyDraft: Story = {
  args: { view: confirmedChangeOrders },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("combobox", { name: /CO-01/ })).toBeDisabled();
    await expect(canvas.queryByRole("button", { name: /Confirm which changes/ })).not.toBeInTheDocument();
  },
};

export const IssuedWithAddition: Story = {
  args: { view: issuedChangeOrders },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Needs billing review", { exact: true })).toBeVisible();
    await expect(canvas.getByText("Accepted after invoice issue · Needs billing review")).toBeVisible();
    await expect(canvas.queryByRole("combobox")).not.toBeInTheDocument();
  },
};

export const PaidWithReduction: Story = {
  args: { view: paidChangeOrders },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("$10,400.00")).toBeVisible();
    await expect(canvas.getAllByText("$10,800.00")).toHaveLength(2);
    await expect(canvas.getByText("Recorded payment")).toBeVisible();
  },
};
