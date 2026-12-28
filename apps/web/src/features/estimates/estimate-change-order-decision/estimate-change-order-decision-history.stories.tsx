import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, within } from "storybook/test";
import { EstimateChangeOrderDecisionHistory } from "./estimate-change-order-decision-history";
import { decisionHistory } from "./estimate-change-order-decision.fixtures";

const meta = {
  title: "Estimates/Change order history",
  component: EstimateChangeOrderDecisionHistory,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto max-w-xl p-4 sm:p-8"><Story /></main>],
  args: { events: decisionHistory },
} satisfies Meta<typeof EstimateChangeOrderDecisionHistory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const RecordedAndCorrected: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Customer decision recorded")).toBeVisible();
    await expect(canvas.getByText("Decision details corrected")).toBeVisible();
    await expect(canvas.getByText("Verified the customer called the office.")).toBeVisible();
    await expect(canvas.getByText(/Accepted.*Email/)).toBeVisible();
    await expect(canvas.getByText(/Accepted.*Phone/)).toBeVisible();
  },
};
