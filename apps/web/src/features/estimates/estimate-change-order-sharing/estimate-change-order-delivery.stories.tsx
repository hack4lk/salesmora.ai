import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { EstimateChangeOrderDelivery, type EstimateChangeOrderDeliveryProps } from "./estimate-change-order-delivery";
import { deliveryValues, sharedResult } from "./estimate-change-order-sharing.fixtures";

const meta = {
  title: "Estimates/Change order delivery",
  component: EstimateChangeOrderDelivery,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto max-w-xl p-4 sm:p-8"><Story /></main>],
} satisfies Meta<typeof EstimateChangeOrderDelivery>;

export default meta;
type DraftStory = StoryObj<Extract<EstimateChangeOrderDeliveryProps, { state: "draft" }>>;
type SharedStory = StoryObj<Extract<EstimateChangeOrderDeliveryProps, { state: "shared" }>>;

export const EmailDetails: DraftStory = {
  args: { state: "draft", value: deliveryValues, onChange: fn() },
};

export const EmailQueued: SharedStory = {
  args: { state: "shared", result: sharedResult("queued"), onCopyLink: fn() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Email queued", { exact: true })).toBeVisible();
    await expect(canvas.getByText("Awaiting response")).toBeVisible();
  },
};

export const PublishedWithoutEmail: SharedStory = {
  args: { state: "shared", result: sharedResult("not-sent"), onCopyLink: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Published without email")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Copy link" }));
    await expect(args.onCopyLink).toHaveBeenCalledOnce();
  },
};

export const DeliveryFailed: SharedStory = {
  args: { state: "shared", result: sharedResult("failed"), onCopyLink: fn() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Email delivery failed")).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Open customer link" })).toBeVisible();
  },
};

export const CopyFailed: SharedStory = {
  args: { state: "shared", result: sharedResult("not-sent"), copyState: "failed", onCopyLink: fn() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("status")).toHaveTextContent("The link could not be copied.");
    await expect(canvas.getByRole("textbox", { name: "Customer link" })).toHaveAttribute("readonly");
  },
};
