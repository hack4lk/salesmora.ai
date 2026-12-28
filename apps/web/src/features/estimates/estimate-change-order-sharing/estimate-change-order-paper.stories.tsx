import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, within } from "storybook/test";
import { EstimateChangeOrderPaper } from "./estimate-change-order-paper";
import { additionDocument, noCostDocument, reductionDocument } from "./estimate-change-order-sharing.fixtures";

const meta = {
  title: "Estimates/Change order paper",
  component: EstimateChangeOrderPaper,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="p-3 sm:p-8"><Story /></main>],
  args: { document: additionDocument },
} satisfies Meta<typeof EstimateChangeOrderPaper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Addition: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const paper = within(canvas.getByRole("article", { name: "Change order document" }));
    await expect(paper.getByText("Dec 31, 2026")).toBeVisible();
    for (const amount of ["$10,000.00", "$10,800.00", "$11,100.00"]) await expect(paper.getByText(amount)).toBeVisible();
    await expect(paper.getAllByText("+$300.00")).toHaveLength(2);
    await expect(canvas.queryByRole("button")).not.toBeInTheDocument();
  },
};

export const Reduction: Story = {
  args: { document: reductionDocument },
  play: async ({ canvasElement }) => {
    const paper = within(canvasElement);
    await expect(paper.getAllByText("-$400.00")).toHaveLength(2);
    await expect(paper.getByText("$10,400.00")).toBeVisible();
  },
};

export const NoCostChange: Story = {
  args: { document: noCostDocument },
  play: async ({ canvasElement }) => {
    const paper = within(canvasElement);
    await expect(paper.getByText("Scope change at no additional cost.")).toBeVisible();
    await expect(paper.getByText("$0.00")).toBeVisible();
    await expect(paper.getAllByText("$10,800.00")).toHaveLength(2);
  },
};
