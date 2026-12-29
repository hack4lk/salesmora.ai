import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { EstimateChangeOrderEditor } from "./estimate-change-order-editor";

const workspaceId = "00000000-0000-4000-8000-000000000001";
const estimateId = "00000000-0000-4000-8000-000000000002";
const orderId = "00000000-0000-4000-8000-000000000003";
const estimateSnapshotId = "00000000-0000-4000-8000-000000000004";
const basis = { estimateId, estimateSnapshotId, estimateRevision: 1, agreementVersion: 0 };

const meta = {
  title: "Estimates/Estimate editor/Change-order draft integration",
  component: EstimateChangeOrderEditor,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto w-full max-w-6xl p-4 sm:p-8"><Story /></main>],
  args: {
    workspaceId, estimateId,
    seed: { state: "new", editor: { estimateNumber: "EST-2048", customerName: "Morgan Lee", today: "2026-12-26", sourceOrderNumbers: {},
      agreement: { basis, originalTotalCents: 100000, agreedTotalCents: 100000, originalDepositCents: 0,
        discount: { type: "none" }, taxRate: "0",
        items: [{ id: `${estimateSnapshotId}:1`, description: "Installation", quantity: "2", unitPrice: "500",
          unit: "", taxable: false, included: false }] } } },
    onSave: fn(async () => ({ orderId, number: "CO-01", version: 1, status: "draft" as const })),
    onNavigate: fn(),
    onReload: fn(),
  },
} satisfies Meta<typeof EstimateChangeOrderEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DetailsStep: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const progress = canvas.getByRole("navigation", { name: "Change order progress" });
    await expect(within(progress).getByText("Details").closest("li")).toHaveAttribute("aria-current", "step");
    await expect(canvas.queryByText("Step 1 of 3")).not.toBeInTheDocument();
    const review = canvas.getByRole("button", { name: "Continue to review" });
    await expect(review).toBeDisabled();
    await userEvent.type(canvas.getByRole("textbox", { name: "Title" }), "Clarify installation sequence");
    await userEvent.type(canvas.getByRole("textbox", { name: "Reason for change" }), "Customer requested clear access.");
    await userEvent.type(canvas.getByRole("textbox", { name: "Proposed scope" }), "Install the north run first.");
    await expect(review).toBeEnabled();
    await userEvent.click(review);
    await expect(args.onSave).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Clarify installation sequence", lines: [], basis }), expect.any(String), undefined);
    await expect(args.onNavigate).toHaveBeenCalledWith(expect.stringContaining(`/change-orders/${orderId}?workspace=${workspaceId}&review=1`), true);
  },
};

export const SaveIncomplete: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Save draft" }));
    await expect(args.onSave).toHaveBeenCalledWith(expect.objectContaining({ title: "", lines: [], basis }), expect.any(String), undefined);
    await expect(args.onNavigate).toHaveBeenCalledWith(expect.stringContaining(`/change-orders/${orderId}?workspace=${workspaceId}`), true);
  },
};

export const MaterialsWithoutPriceAccess: Story = {
  args: { catalog: { canViewPrices: false, search: fn(async () => [{
    id: "00000000-0000-4000-8000-000000000005", name: "Cabinet hinge", unit: "each", sku: "HINGE-01", priceCents: 1250,
  }]) } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Add from Materials" }));
    await userEvent.type(canvas.getByRole("combobox", { name: "From catalog" }), "hinge");
    const option = await canvas.findByRole("option", { name: /Cabinet hinge/ });
    await expect(option).not.toHaveTextContent("$12.50");
    await userEvent.click(option);
    await expect(canvas.getByRole("textbox", { name: "Description of new item" })).toHaveValue("Cabinet hinge");
    await expect(canvas.getByRole("textbox", { name: "New unit price (USD)" })).toHaveValue("");
  },
};

export const ContinueFromReview: Story = {
  args: {
    initialReview: true,
    seed: {
      state: "draft", status: "draft", id: orderId, number: "CO-01", version: 2, canEdit: true, canShare: true,
      canEmail: true, recipientEmail: "customer@example.test",
      reviewHash: "a".repeat(64), sharingIssue: null, editor: meta.args.seed.editor,
      draft: { basis, title: "Confirm installation sequence", reason: "Keep the entrance clear", scope: "Install the north run first.",
        validUntil: "", internalNotes: "", lines: [] },
      document: {
        number: "CO-01", estimateNumber: "EST-2048", estimateRevision: 1, title: "Confirm installation sequence",
        reason: "Keep the entrance clear", scope: "Install the north run first.", recipientName: "Morgan Lee", validUntil: null,
        business: { name: "Harbor Home", address: "", phone: "", email: "", licenseLine: "" }, lines: [],
        originalTotalCents: 100000, deltaCents: 0,
        before: { subtotalCents: 100000, discountCents: 0, taxCents: 0, totalCents: 100000 },
        after: { subtotalCents: 100000, discountCents: 0, taxCents: 0, totalCents: 100000 },
      },
    },
    onShare: fn(async () => ({ orderId })),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Confirm and continue" }));
    await expect(args.onShare).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Publish without email" }));
    await expect(args.onShare).toHaveBeenCalledWith(orderId, 2, "a".repeat(64), expect.any(String), { mode: "publish" });
  },
};
