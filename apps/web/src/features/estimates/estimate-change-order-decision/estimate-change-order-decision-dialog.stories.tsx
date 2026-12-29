import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { estimateButton } from "../estimate-ui";
import { EstimateChangeOrderDecisionDialog, type EstimateChangeOrderDecisionDialogProps } from "./estimate-change-order-decision-dialog";
import { blankDecision, correctReview, originalDecision, recordReview } from "./estimate-change-order-decision.fixtures";

function DecisionStory({ value: initial, onConfirm, ...args }: Omit<EstimateChangeOrderDecisionDialogProps, "open" | "onChange" | "onClose">) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(initial);
  return <>
    <button type="button" className={estimateButton} onClick={() => { setValue(initial); setOpen(true); }}>Open decision review</button>
    <EstimateChangeOrderDecisionDialog {...args} open={open} value={value} onChange={setValue}
      onClose={() => setOpen(false)} onConfirm={onConfirm} />
  </>;
}

const meta = {
  title: "Estimates/Change order decision",
  component: DecisionStory,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto max-w-xl p-4 sm:p-8"><Story /></main>],
  args: { review: recordReview, value: blankDecision, onConfirm: fn() },
} satisfies Meta<typeof DecisionStory>;

export default meta;
type Story = StoryObj<typeof meta>;

async function openDialog(canvasElement: HTMLElement) {
  await userEvent.click(within(canvasElement).getByRole("button", { name: "Open decision review" }));
  const dialog = await within(canvasElement.ownerDocument.body).findByRole("alertdialog");
  await waitFor(() => expect(dialog).toBeVisible());
  return within(dialog);
}

export const Accept: Story = {
  play: async ({ canvasElement, args }) => {
    const dialog = await openDialog(canvasElement);
    await expect(dialog.getByText("$11,100.00")).toBeVisible();
    const confirm = dialog.getByRole("button", { name: "Confirm decision" });
    await expect(confirm).toBeDisabled();
    await userEvent.selectOptions(dialog.getByRole("combobox", { name: "How the decision was received" }), "email");
    await userEvent.click(confirm);
    await expect(args.onConfirm).toHaveBeenCalledWith({
      mode: "record", orderId: "lighting", expectedVersion: 2, decisionDate: recordReview.today,
      note: "", channel: "email", outcome: "accepted",
    });
  },
};

export const Decline: Story = {
  args: { value: { ...blankDecision, outcome: "declined", channel: "phone" } },
  play: async ({ canvasElement, args }) => {
    const dialog = await openDialog(canvasElement);
    await expect(dialog.getAllByText("$10,800.00")).toHaveLength(2);
    await expect(dialog.getByText("$0.00")).toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "Confirm decision" }));
    await expect(args.onConfirm).toHaveBeenCalledWith(expect.objectContaining({ mode: "record", outcome: "declined" }));
  },
};

export const CorrectDetails: Story = {
  args: {
    review: correctReview,
    value: { ...blankDecision, decisionDate: originalDecision.decisionDate, channel: originalDecision.channel, note: originalDecision.note },
  },
  play: async ({ canvasElement, args }) => {
    const dialog = await openDialog(canvasElement);
    await expect(dialog.queryByRole("combobox", { name: "Customer decision" })).not.toBeInTheDocument();
    await expect(dialog.getByText("$11,250.00")).toBeVisible();
    const confirm = dialog.getByRole("button", { name: "Confirm correction" });
    await expect(confirm).toBeDisabled();
    await userEvent.selectOptions(dialog.getByRole("combobox", { name: "How the decision was received" }), "phone");
    await userEvent.type(dialog.getByRole("textbox", { name: "Reason for correction" }), "Verified the customer called.");
    await userEvent.click(confirm);
    await expect(args.onConfirm).toHaveBeenCalledWith({
      mode: "correct", previousDecisionId: originalDecision.id, orderId: "lighting", expectedVersion: 3,
      decisionDate: originalDecision.decisionDate, note: originalDecision.note, channel: "phone",
      reason: "Verified the customer called.",
    });
  },
};

export const FutureDate: Story = {
  args: { value: { ...blankDecision, decisionDate: "2026-11-19", channel: "email" } },
  play: async ({ canvasElement, args }) => {
    const dialog = await openDialog(canvasElement);
    await expect(dialog.getByLabelText("Decision date")).toHaveAttribute("aria-invalid", "true");
    await expect(dialog.getByRole("button", { name: "Confirm decision" })).toBeDisabled();
    await expect(args.onConfirm).not.toHaveBeenCalled();
  },
};

export const StaleReview: Story = {
  args: { review: { state: "stale" } },
  play: async ({ canvasElement, args }) => {
    const dialog = await openDialog(canvasElement);
    await expect(dialog.getByText("The order or its decision changed.", { exact: false })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Confirm decision" })).toBeDisabled();
    await expect(args.onConfirm).not.toHaveBeenCalled();
  },
};

export const PermissionDenied: Story = {
  args: { review: { state: "forbidden" } },
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement);
    await expect(dialog.queryByText("Morgan Lee")).not.toBeInTheDocument();
    await expect(dialog.getByRole("button", { name: "Confirm decision" })).toBeDisabled();
  },
};
