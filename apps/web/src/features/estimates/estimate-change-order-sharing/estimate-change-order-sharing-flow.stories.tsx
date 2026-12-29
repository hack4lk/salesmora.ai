import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { changeOrderCreationFlowCopy } from "../estimate-change-order-draft/estimate-change-order-draft.data";
import { EstimateCreationFlow } from "../estimate-creation-flow/estimate-creation-flow";
import { EstimateChangeOrderDelivery } from "./estimate-change-order-delivery";
import { EstimateChangeOrderPaper } from "./estimate-change-order-paper";
import {
  changeOrderSharingData as copy,
  type ChangeOrderDeliveryValues,
  type ChangeOrderSharedResult,
} from "./estimate-change-order-sharing.data";
import { additionDocument, deliveryValues, sharedResult } from "./estimate-change-order-sharing.fixtures";

type ShareRequest = { action: "send"; delivery: ChangeOrderDeliveryValues } | { action: "publish" };

function SharingFlow({ stale = false, onBackToDetails, onShare }: {
  stale?: boolean;
  onBackToDetails: () => void;
  onShare: (request: ShareRequest) => Promise<ChangeOrderSharedResult>;
}) {
  const [step, setStep] = useState<"review" | "send">("review");
  const [delivery, setDelivery] = useState(deliveryValues);
  const [result, setResult] = useState<ChangeOrderSharedResult | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const canSend = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(delivery.email.trim()) && !!delivery.subject.trim();

  async function share(request: ShareRequest) {
    if (stale || pending) return;
    setPending(true);
    setError("");
    try {
      setResult(await onShare(request));
    } catch {
      setError("The change order could not be shared. Review the delivery details and try again.");
    } finally {
      setPending(false);
    }
  }

  if (result) return <EstimateChangeOrderDelivery state="shared" result={result} />;

  return <EstimateCreationFlow step={step} copy={changeOrderCreationFlowCopy}
    pending={pending} error={stale ? copy.stale : error || undefined}
    continueDisabled={stale} sendDisabled={stale || !canSend} publishDisabled={stale}
    onBack={() => { if (step === "send") setStep("review"); else onBackToDetails(); }}
    onContinue={() => setStep("send")}
    onSend={() => { if (canSend) void share({ action: "send", delivery }); }}
    onPublish={() => { void share({ action: "publish" }); }}>
    <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <EstimateChangeOrderPaper document={additionDocument} />
      {step === "send" ? <EstimateChangeOrderDelivery state="draft" value={delivery} disabled={pending} onChange={setDelivery} />
        : <p className="m-0 rounded-xl bg-paper p-4 text-sm text-muted">{copy.reviewHint}</p>}
    </div>
  </EstimateCreationFlow>;
}

const meta = {
  title: "Estimates/Estimate editor/Change-order sharing integration",
  component: SharingFlow,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto w-full max-w-7xl p-4 sm:p-8"><Story /></main>],
  args: {
    onBackToDetails: fn(),
    onShare: fn(async (request: ShareRequest) => sharedResult(request.action === "send" ? "queued" : "not-sent")),
  },
} satisfies Meta<typeof SharingFlow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SendAfterReview: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const paper = () => within(canvas.getByRole("article", { name: "Change order document" }));
    await expect(paper().getByText("$11,100.00")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Publish and send email" })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Confirm and continue" }));
    await expect(args.onShare).not.toHaveBeenCalled();
    await expect(paper().getByText("$11,100.00")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Publish and send email" }));
    await expect(args.onShare).toHaveBeenCalledWith({ action: "send", delivery: deliveryValues });
    await expect(await canvas.findByText("Email queued", { exact: true })).toBeVisible();
    await expect(canvas.getByText("Awaiting response")).toBeVisible();
  },
};

export const PublishWithoutEmail: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Confirm and continue" }));
    await userEvent.clear(canvas.getByRole("textbox", { name: "Delivery email" }));
    await expect(canvas.getByRole("button", { name: "Publish and send email" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Publish without email" }));
    await expect(args.onShare).toHaveBeenCalledWith({ action: "publish" });
    await expect(await canvas.findByText("Published without email")).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Open customer link" })).toBeVisible();
  },
};

export const StaleReview: Story = {
  args: { stale: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent(copy.stale);
    await expect(canvas.getByRole("button", { name: "Confirm and continue" })).toBeDisabled();
    await expect(args.onShare).not.toHaveBeenCalled();
  },
};
