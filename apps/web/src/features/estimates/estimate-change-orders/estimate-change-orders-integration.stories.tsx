import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { estimateRecordFixture, estimateSeedFixture } from "../../api/api-estimate.fixtures";
import { EstimateEditorForm } from "../estimate-editor-page/estimate-editor-form";
import { estimateChangeOrdersData as copy } from "./estimate-change-orders.data";
import { acceptedView, draftView, emptyView, pendingView, readOnlyView } from "./estimate-change-orders.fixtures";

const values: typeof estimateRecordFixture.values = {
  ...estimateRecordFixture.values,
  items: [
    { description: "Cabinetry and installation", quantity: "1", unitPrice: "7600.00", taxable: false, included: false },
    { description: "Countertop preparation and fitting", quantity: "1", unitPrice: "2000.00", taxable: false, included: false },
    { description: "Tile backsplash", quantity: "1", unitPrice: "400.00", taxable: false, included: false },
  ],
  totals: { discount: { type: "none" }, taxRate: "0" },
  terms: { ...estimateRecordFixture.values.terms, deposit: { type: "none" } },
};
const acceptedEstimate = { ...estimateRecordFixture, values, status: "accepted", sharing: "shared" } as const;
const acceptedSeed = {
  ...estimateSeedFixture,
  estimate: acceptedEstimate,
  capabilities: { ...estimateSeedFixture.capabilities, update: false, delete: false },
};

const createOrder = fn();
const openDraft = fn();
const openPending = fn();
const openDecision = fn();
const createRevision = fn();

const meta = {
  title: "Estimates/Estimate editor/Change-order integration",
  component: EstimateEditorForm,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto w-full max-w-7xl p-4 sm:p-8"><Story /></main>],
  args: {
    seed: acceptedSeed,
    values: { ...values, items: values.items.map((item, index) => ({ ...item, id: `estimate-item-${index + 1}` })) },
    dirty: false,
    onChange: fn(),
    onSave: fn(),
    onNavigate: fn(),
    onPreview: fn(),
    onDuplicate: fn(),
    changeOrderWorkflow: { kind: "change-orders", view: acceptedView, onCreateOrder: createOrder },
  },
} satisfies Meta<typeof EstimateEditorForm>;

export default meta;
type Story = StoryObj<typeof meta>;

function panel(canvasElement: HTMLElement) {
  return within(within(canvasElement).getByRole("region", { name: copy.title }));
}

async function openMenu(canvasElement: HTMLElement) {
  await userEvent.click(within(canvasElement).getByRole("button", { name: /^Actions for / }));
  const menu = within(canvasElement.ownerDocument.body);
  await waitFor(() => expect(menu.getByRole("menu")).toBeVisible());
  return within(menu.getByRole("menu"));
}

export const NoChangeOrders: Story = {
  args: { changeOrderWorkflow: { kind: "change-orders", view: emptyView, onCreateOrder: createOrder } },
  play: async ({ canvasElement }) => {
    const card = panel(canvasElement);
    await expect(card.getByText(copy.createHint, { exact: false })).toBeVisible();
    await expect(card.getAllByText("$10,000.00")).toHaveLength(2);
    await expect(card.getByText("$0.00")).toBeVisible();
    const menu = await openMenu(canvasElement);
    await userEvent.click(menu.getByRole("menuitem", { name: copy.create }));
    await expect(createOrder).toHaveBeenCalled();
  },
};

export const AcceptedHistory: Story = {
  args: {
    changeOrderWorkflow: {
      kind: "change-orders",
      view: { ...acceptedView, orders: acceptedView.orders.map(order => ({ ...order, canOpen: true })) },
      onCreateOrder: createOrder,
      onOpenOrder: openDecision,
    },
  },
  play: async ({ canvasElement }) => {
    const card = panel(canvasElement);
    await expect(card.getByText("$10,800.00")).toBeVisible();
    await expect(card.getByText("+$800.00")).toBeVisible();
    await expect(card.getByText("+$1,200.00")).toBeVisible();
    await expect(card.getByText("-$400.00")).toBeVisible();
    await expect(card.getByText("Oct 21, 2026", { exact: false })).toBeVisible();
    await userEvent.click(card.getByRole("button", { name: "View recorded decision CO-02" }));
    await expect(openDecision).toHaveBeenCalledWith("backsplash");
  },
};

export const DraftInProgress: Story = {
  args: {
    changeOrderWorkflow: {
      kind: "change-orders", view: draftView,
      onCreateOrder: createOrder, onOpenOrder: openDraft,
    },
  },
  play: async ({ canvasElement }) => {
    const card = panel(canvasElement);
    await expect(card.getByText("$10,800.00")).toBeVisible();
    await expect(card.getByText("$11,100.00")).toBeVisible();
    const menu = await openMenu(canvasElement);
    await expect(menu.queryByRole("menuitem", { name: copy.create })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(card.getByRole("button", { name: "Continue draft CO-03" }));
    await expect(openDraft).toHaveBeenCalledWith("lighting");
  },
};

export const AwaitingResponse: Story = {
  args: {
    changeOrderWorkflow: {
      kind: "change-orders",
      view: pendingView,
      onCreateOrder: createOrder, onOpenOrder: openPending,
    },
  },
  play: async ({ canvasElement }) => {
    const card = panel(canvasElement);
    await expect(card.getByText("Awaiting response")).toBeVisible();
    await expect(card.getByText("$10,800.00")).toBeVisible();
    const menu = await openMenu(canvasElement);
    await expect(menu.queryByRole("menuitem", { name: copy.create })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(card.getByRole("button", { name: "View pending order CO-03" }));
    await expect(openPending).toHaveBeenCalledWith("lighting");
  },
};

export const ReadOnly: Story = {
  args: {
    seed: { ...acceptedSeed, capabilities: { ...acceptedSeed.capabilities, create: false, archive: false } },
    changeOrderWorkflow: {
      kind: "change-orders", view: readOnlyView,
      onOpenOrder: openDraft,
    },
  },
  play: async ({ canvasElement }) => {
    const card = panel(canvasElement);
    await expect(card.getByText("$10,800.00")).toBeVisible();
    await expect(card.queryByRole("button")).not.toBeInTheDocument();
    const menu = await openMenu(canvasElement);
    await expect(menu.queryByRole("menuitem", { name: copy.create })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
  },
};

export const ArchivedAcceptedEstimate: Story = {
  args: {
    seed: { ...acceptedSeed, estimate: { ...acceptedEstimate, archived: true } },
    onRestore: fn(),
  },
  play: async ({ canvasElement }) => {
    await expect(panel(canvasElement).getByText("$10,800.00")).toBeVisible();
    const menu = await openMenu(canvasElement);
    await expect(menu.queryByRole("menuitem", { name: copy.create })).not.toBeInTheDocument();
    await expect(menu.getByRole("menuitem", { name: "Restore estimate" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
  },
};

export const RevisionEligibleEstimate: Story = {
  args: {
    seed: { ...acceptedSeed, estimate: { ...acceptedEstimate, status: "sent" } },
    changeOrderWorkflow: { kind: "revision" }, onRevise: createRevision,
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("region", { name: copy.title })).not.toBeInTheDocument();
    const menu = await openMenu(canvasElement);
    await userEvent.click(menu.getByRole("menuitem", { name: copy.create }));
    await expect(createRevision).toHaveBeenCalled();
  },
};
