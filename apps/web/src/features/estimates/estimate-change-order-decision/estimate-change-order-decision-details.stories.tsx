import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { EstimateChangeOrderDecisionDetails } from "./estimate-change-order-decision-details";
import { recordReview } from "./estimate-change-order-decision.fixtures";

const orderId = "00000000-0000-4000-8000-000000000001";
const snapshotHash = "a".repeat(64);
const meta = {
  title: "Estimates/Change order decisions/Staff details",
  component: EstimateChangeOrderDecisionDetails,
  decorators: [Story => <main className="mx-auto grid max-w-3xl gap-4 p-6"><Story /></main>],
  args: {
    review: {
      order: { ...recordReview.order, id: orderId, status: "published" }, snapshotHash, today: recordReview.today, timezone: recordReview.timezone,
      canDecide: true, canCorrectDecision: false, decision: null, depositReview: null, needsBillingReview: false,
      agreement: { originalTotalCents: 1_000_000, agreedTotalCents: 1_080_000, acceptedDeltaCents: 80_000, version: 2 },
      history: { events: [{ kind: "shared", id: orderId }], nextCursor: null },
    },
    actions: { submit: fn(async () => undefined), readHistory: fn(async () => ({ events: [], nextCursor: null })), onRecorded: fn(), reload: fn() },
    children: null,
  },
} satisfies Meta<typeof EstimateChangeOrderDecisionDetails>;

export default meta;
type Story = StoryObj<typeof meta>;

export const RecordAcceptance: Story = {
  play: async ({ canvasElement, args }) => {
    if (!args.actions) throw new Error("The acceptance story requires decision actions.");
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Mark accepted" }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await expect(within(dialog).getByText("$11,100.00")).toBeVisible();
    await userEvent.selectOptions(within(dialog).getByRole("combobox", { name: "How the decision was received" }), "email");
    await userEvent.click(within(dialog).getByRole("button", { name: "Confirm decision" }));
    await expect(args.actions.submit).toHaveBeenCalledWith(expect.objectContaining({
      orderId, mode: "record", outcome: "accepted", channel: "email", expectedVersion: 2,
    }), snapshotHash, expect.any(String));
    await expect(args.actions.onRecorded).toHaveBeenCalled();
  },
};

export const ReadOnly: Story = {
  args: { review: { ...meta.args.review, canDecide: false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Awaiting response")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Mark accepted" })).not.toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: "Mark declined" })).not.toBeInTheDocument();
  },
};
