import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { PublicEstimateChangeOrder } from "./public-estimate-change-order";
import { additionDocument } from "./estimate-change-order-sharing.fixtures";

const publicSample = { ...additionDocument, internalNotes: "PRIVATE_CHANGE_ORDER_NOTE" };

const meta = {
  title: "Estimates/Public change order",
  component: PublicEstimateChangeOrder,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="p-3 sm:p-8"><Story /></main>],
  args: { source: { state: "ready", document: publicSample }, onPrint: fn() },
} satisfies Meta<typeof PublicEstimateChangeOrder>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Available: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("article", { name: "Change order document" })).toBeVisible();
    await expect(canvas.getByRole("link", { name: "(718) 555-0148" })).toHaveAttribute("href", "tel:7185550148");
    await expect(canvas.getByRole("link", { name: "estimates@example.test" })).toBeVisible();
    await expect(canvas.queryByText(publicSample.internalNotes)).not.toBeInTheDocument();
    await expect(canvas.getAllByRole("button")).toHaveLength(1);
    await userEvent.click(canvas.getByRole("button", { name: "Print change order" }));
    await expect(args.onPrint).toHaveBeenCalledOnce();
  },
};

export const Expired: Story = {
  args: { source: { state: "expired" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: "This change order has expired" })).toBeVisible();
    await expect(canvas.queryByRole("article")).not.toBeInTheDocument();
  },
};

export const Withdrawn: Story = {
  args: { source: { state: "withdrawn" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: "This change order was withdrawn" })).toBeVisible();
    await expect(canvas.queryByRole("article")).not.toBeInTheDocument();
  },
};
