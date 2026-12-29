import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { EstimateChangeOrderDraft, type EstimateChangeOrderDraftProps } from "./estimate-change-order-draft";
import {
  additionDraft, blankDraft, changeOrderSourceFixture, excessiveRemovalDraft, mockChangeOrderReview,
  removalDraft, replacementDraft, scopeOnlyDraft,
} from "./estimate-change-order-draft.fixtures";

function EditableDraft(args: EstimateChangeOrderDraftProps) {
  const [value, setValue] = useState(args.value);
  const [reloaded, setReloaded] = useState(false);
  const stale = args.review.pricing.state === "stale" && !reloaded;
  return <EstimateChangeOrderDraft {...args} value={value} review={stale ? args.review : mockChangeOrderReview(value)}
    onChange={next => { setValue(next); args.onChange?.(next); }}
    onReload={args.onReload ? () => { args.onReload?.(); setReloaded(true); } : undefined} />;
}

const meta = {
  title: "Estimates/Change order draft",
  component: EstimateChangeOrderDraft,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto w-full max-w-5xl p-4 sm:p-8"><Story /></main>],
  render: args => <EditableDraft {...args} />,
  args: { source: changeOrderSourceFixture, value: blankDraft, review: mockChangeOrderReview(blankDraft) },
} satisfies Meta<typeof EstimateChangeOrderDraft>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EmptyDraft: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("form")).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Add custom item" }));
    const line = canvas.getByRole("group", { name: "Add item · Line 1" });
    await expect(within(line).getByRole("textbox", { name: "Description of new item" })).toHaveFocus();
    await userEvent.click(within(line).getByRole("button", { name: "Delete change line 1" }));
    await expect(line).not.toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: "Add custom item" })).toHaveFocus();
  },
};

export const Addition: Story = {
  args: { value: additionDraft },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const prices = within(canvas.getByRole("region", { name: "Price impact" }));
    await expect(prices.getByText("+$300.00")).toBeVisible();
    await expect(prices.getByText("$11,100.00")).toBeVisible();
  },
};

export const PartialRemoval: Story = {
  args: { value: removalDraft },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("combobox", { name: "Agreed item" })).toHaveValue("pantry");
    await expect(canvas.getByText("3 available", { exact: false })).toBeVisible();
    await expect(within(canvas.getByRole("region", { name: "Price impact" })).getByText("-$400.00")).toBeVisible();
  },
};

export const Replacement: Story = {
  args: { value: replacementDraft },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("textbox", { name: "Quantity to replace" })).toHaveValue("2");
    await expect(canvas.getByRole("textbox", { name: "Description of new item" })).toHaveValue("Hardwood shelf and installation");
    await expect(within(canvas.getByRole("region", { name: "Price impact" })).getByText("+$200.00")).toBeVisible();
  },
};

export const NoCostScopeChange: Story = {
  args: { value: scopeOnlyDraft },
  play: async ({ canvasElement }) => {
    const prices = within(within(canvasElement).getByRole("region", { name: "Price impact" }));
    await expect(prices.getByText("$0.00")).toBeVisible();
    await expect(prices.getAllByText("$10,800.00")).toHaveLength(2);
  },
};

export const ExcessiveQuantity: Story = {
  args: { value: excessiveRemovalDraft },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const quantity = canvas.getByRole("textbox", { name: "Quantity to remove" });
    await expect(quantity).toHaveAttribute("aria-invalid", "true");
    await expect(canvas.getByText("Enter a quantity within the remaining agreed scope.")).toBeVisible();
    await userEvent.clear(quantity);
    await userEvent.type(quantity, "1");
    await expect(quantity).toHaveAttribute("aria-invalid", "false");
    await expect(within(canvas.getByRole("region", { name: "Price impact" })).getByText("$10,400.00")).toBeVisible();
  },
};

export const StaleAgreement: Story = {
  args: { value: replacementDraft, review: { pricing: { state: "stale" } }, onReload: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent("The agreed scope changed.");
    await expect(canvas.getByRole("textbox", { name: "Title" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Reload agreement" }));
    await expect(args.onReload).toHaveBeenCalledOnce();
    await expect(canvas.getByRole("textbox", { name: "Title" })).toBeEnabled();
  },
};
