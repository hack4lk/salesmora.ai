import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { EstimateChangeOrderPaper } from "../estimate-change-order-sharing/estimate-change-order-paper";
import { additionDocument } from "../estimate-change-order-sharing/estimate-change-order-sharing.fixtures";
import { EstimateChangeOrders } from "../estimate-change-orders/estimate-change-orders";
import { pendingView } from "../estimate-change-orders/estimate-change-orders.fixtures";
import { estimateButton } from "../estimate-ui";
import { EstimateChangeOrderDecisionDialog } from "./estimate-change-order-decision-dialog";
import { EstimateChangeOrderDecisionHistory, EstimateChangeOrderDecisionStatus } from "./estimate-change-order-decision-history";
import type { ChangeOrderDecisionCommand, ChangeOrderRecordedDecision } from "./estimate-change-order-decision.data";
import { blankDecision, mockDecisionView, recordReview } from "./estimate-change-order-decision.fixtures";

function DecisionFlow({ canDecide = true, onRecord }: {
  canDecide?: boolean;
  onRecord: (request: ChangeOrderDecisionCommand) => Promise<ChangeOrderRecordedDecision>;
}) {
  const [showOrder, setShowOrder] = useState(false);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(blankDecision);
  const [decision, setDecision] = useState<ChangeOrderRecordedDecision | null>(null);
  const view = decision ? mockDecisionView(decision) : pendingView;

  if (!showOrder) return <EstimateChangeOrders view={view} onOpenOrder={() => setShowOrder(true)} />;

  return <div className="grid gap-5">
    <button type="button" className={`${estimateButton} justify-self-start`} onClick={() => setShowOrder(false)}>Back to estimate</button>
    <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <EstimateChangeOrderPaper document={additionDocument} />
      <div className="grid min-w-0 gap-4">
        <EstimateChangeOrderDecisionStatus decision={decision} onRecord={canDecide && !decision ? outcome => {
          setValue({ ...blankDecision, outcome });
          setOpen(true);
        } : undefined} />
        <EstimateChangeOrderDecisionHistory events={[
          { kind: "shared", id: "shared-event" },
          ...(decision ? [{ kind: "recorded" as const, id: decision.id, decision }] : []),
        ]} />
      </div>
    </div>
    <EstimateChangeOrderDecisionDialog open={open} review={recordReview} value={value} onChange={setValue}
      onClose={() => setOpen(false)} onConfirm={async request => {
        const saved = await onRecord(request);
        setDecision(saved);
        setOpen(false);
        setShowOrder(false);
      }} />
  </div>;
}

const meta = {
  title: "Estimates/Estimate editor/Change-order decision integration",
  component: DecisionFlow,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto w-full max-w-7xl p-4 sm:p-8"><Story /></main>],
  args: {
    onRecord: fn(async (request: ChangeOrderDecisionCommand) => {
      if (request.mode !== "record") throw new Error("Expected a sample decision.");
      return { id: "sample-decision", outcome: request.outcome, decisionDate: request.decisionDate, channel: request.channel, note: request.note };
    }),
  },
} satisfies Meta<typeof DecisionFlow>;

export default meta;
type Story = StoryObj<typeof meta>;

async function record(canvasElement: HTMLElement, action: string) {
  const canvas = within(canvasElement);
  await userEvent.click(canvas.getByRole("button", { name: "View pending order CO-03" }));
  await userEvent.click(canvas.getByRole("button", { name: action }));
  const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("alertdialog"));
  await userEvent.selectOptions(dialog.getByRole("combobox", { name: "How the decision was received" }), "email");
  await userEvent.click(dialog.getByRole("button", { name: "Confirm decision" }));
  return within(await canvas.findByRole("region", { name: "Change orders" }));
}

export const AcceptanceUpdatesAgreement: Story = {
  play: async ({ canvasElement }) => {
    const panel = await record(canvasElement, "Mark accepted");
    await expect(panel.getByText("$11,100.00")).toBeVisible();
    await expect(panel.getByText("+$1,100.00")).toBeVisible();
    const decision = panel.getByRole("button", { name: "View recorded decision CO-03" });
    await userEvent.click(decision);
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("region", { name: "Change order history" })).toHaveTextContent("Customer decision recorded");
  },
};

export const DeclineKeepsAgreement: Story = {
  play: async ({ canvasElement }) => {
    const panel = await record(canvasElement, "Mark declined");
    await expect(panel.getByText("$10,800.00")).toBeVisible();
    await expect(panel.getByText("Declined")).toBeVisible();
  },
};

export const ReadOnlyOrder: Story = {
  args: { canDecide: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "View pending order CO-03" }));
    const status = within(canvas.getByRole("region", { name: "Change order status" }));
    await expect(status.getByText("Awaiting response")).toBeVisible();
    await expect(status.queryByRole("button", { name: "Mark accepted" })).not.toBeInTheDocument();
  },
};
