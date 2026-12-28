import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, within } from "storybook/test";
import { EstimateChangeOrders } from "./estimate-change-orders";
import { estimateChangeOrdersData as copy } from "./estimate-change-orders.data";
import { acceptedView, draftView, emptyView, pendingView, readOnlyView } from "./estimate-change-orders.fixtures";

const meta = {
  title: "Estimates/Change orders",
  component: EstimateChangeOrders,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto w-full max-w-2xl p-4 sm:p-8"><Story /></main>],
  args: { view: acceptedView },
} satisfies Meta<typeof EstimateChangeOrders>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AcceptedHistory: Story = {
  args: { view: acceptedView },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("region", { name: copy.title })).toBeVisible();
    await expect(canvas.getAllByRole("listitem")).toHaveLength(2);
    await expect(canvas.getByText("$10,800.00")).toBeVisible();
  },
};

export const NoChangeOrders: Story = {
  args: { view: emptyView, canCreate: true },
};

export const DraftInProgress: Story = {
  args: { view: draftView, onOpenOrder: fn() },
};

export const AwaitingResponse: Story = {
  args: { view: pendingView, onOpenOrder: fn() },
};

export const ReadOnly: Story = {
  args: { view: readOnlyView },
};
