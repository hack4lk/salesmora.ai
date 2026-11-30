import { StrictMode } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, userEvent, waitFor, within } from "storybook/test";
import { createInvoiceDraftSchema } from "@salesmora/contracts";
import { estimateLinkedRecordData as linked } from "../../estimates/estimate-linked-record/estimate-linked-record.data";
import { invoiceCreationFlowData as flow } from "../invoice-creation-flow/invoice-creation-flow.data";
import { invoiceDetailsCardStoryData as details } from "../invoice-details-card/invoice-details-card.data";
import { invoiceDetailsPageStoryValues } from "../invoice-details-page/invoice-details-page.data";
import { InvoiceDraftEditor } from "./invoice-draft-editor";
import { invoiceDraftEditorData as c } from "./invoice-draft-editor.data";
import { listPendingInvoices, removePendingInvoice, savePendingInvoice } from "./invoice-draft-recovery";
import { invoicePreviewPageData as previewCopy } from "../invoice-preview-page/invoice-preview-page.data";

const customerId = "00000000-0000-4000-8000-000000000001";
const invoiceId = "00000000-0000-4000-8000-000000000002";
const jobId = "00000000-0000-4000-8000-000000000003";
const workspaceId = "00000000-0000-4000-8000-000000000004";
const submissionId = "00000000-0000-4000-8000-000000000005";
const identity = { userId: "storybook-invoice-recovery-user", workspaceId };
const otherIdentity = { userId: "storybook-invoice-recovery-other", workspaceId };
const customer = { ...linked.stories.customer, id: customerId, customer: { id: customerId, name: "Jordan Lee" } };
const values = structuredClone(invoiceDetailsPageStoryValues);
const persistedValues = { ...values, items: values.items.map(item => ({
  description: item.description, quantity: item.quantity, unitPrice: item.unitPrice,
  taxable: item.taxable, included: item.included,
})) };
const writes = fn();
const resolutions = fn();
let writeFailure = 0, readOnly = false, contextState: "ready" | "changed" = "ready";
let writeFailureCode = "error";
let resolution: { state: "cancelled" } | { state: "created"; invoiceId: string } = { state: "cancelled" };
let resolutionFailure = false;
const pendingSubmission = {
  version: 1 as const, userId: identity.userId,
  input: createInvoiceDraftSchema.parse({ workspaceId, submissionId, customerId, parentType: "customer", parentId: customerId, values: persistedValues }),
};
async function clearFixtures() {
  for (const actor of [identity, otherIdentity]) {
    for (const item of await listPendingInvoices(actor)) await removePendingInvoice(item);
  }
}
const meta = {
  title: "Invoices/InvoiceDraftEditor",
  component: InvoiceDraftEditor,
  tags: ["!dev"],
  parameters: { layout: "fullscreen" },
  decorators: [Story => <StrictMode><main className="mx-auto min-h-screen max-w-6xl bg-canvas p-4 sm:p-8"><Story /></main></StrictMode>],
  args: {
    identity,
    draft: { kind: "new", customerId, parentType: "customer", parentId: customerId, values, canCreate: true },
    linkedRecord: { record: customer }, members: details.members, onBack: fn(), onNavigate: fn(), onSaved: fn(),
  },
  beforeEach: async () => {
    await clearFixtures();
    writes.mockClear(); resolutions.mockClear(); writeFailure = 0; writeFailureCode = "error"; readOnly = false; contextState = "ready";
    resolution = { state: "cancelled" }; resolutionFailure = false;
    let version = 1;
    let savedValues = structuredClone(persistedValues);
    let parent = { customerId, parentType: "customer", parentId: customerId };
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input), "http://localhost"), method = init?.method ?? "GET";
      if (!url.pathname.startsWith("/api/invoices")) return original(input, init);
      if (url.pathname.endsWith("/resolve") && method === "POST") {
        resolutions(JSON.parse(String(init?.body)));
        if (resolutionFailure) return Response.json({ error: "Access unavailable." }, { status: 404 });
        return Response.json(resolution);
      }
      if (method === "GET") return Response.json({ id: invoiceId, ...parent,
        version, updatedAt: "2026-01-01T00:00:00.000Z", values: savedValues, canEdit: !readOnly && contextState === "ready", contextState });
      if (method === "POST" || method === "PATCH") {
        const command = JSON.parse(String(init?.body));
        writes({ method, command });
        if (writeFailure) {
          const status = writeFailure; writeFailure = 0;
          return Response.json({ error: "Save failed.", code: status === 409 && writeFailureCode === "error" ? "conflict" : writeFailureCode }, { status });
        }
        savedValues = command.values;
        if (method === "POST") parent = { customerId: command.customerId, parentType: command.parentType, parentId: command.parentId };
        if (method === "PATCH") version++;
        return Response.json({ id: invoiceId, version, updatedAt: "2026-01-01T00:00:00.000Z" });
      }
      throw new Error(`Unmocked invoice request: ${method} ${url.pathname}`);
    };
    return async () => { globalThis.fetch = original; await clearFixtures(); };
  },
} satisfies Meta<typeof InvoiceDraftEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NewCustomer: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByRole("button", { name: flow.continue.details })).toBeEnabled());
    await userEvent.click(await canvas.findByRole("button", { name: flow.save }));
    await expect(await canvas.findByText(c.saved)).toBeVisible();
    await expect(writes).toHaveBeenCalledTimes(1);
    await expect(writes).toHaveBeenCalledWith(expect.objectContaining({ method: "POST",
      command: expect.objectContaining({ customerId, parentType: "customer", parentId: customerId, submissionId: expect.any(String) }) }));
    await waitFor(() => expect(args.onSaved).toHaveBeenCalledWith(invoiceId));
  },
};

export const CreateWithoutUpdate: Story = {
  beforeEach: () => { readOnly = true; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: flow.save }));
    await expect(await canvas.findByText(c.saved)).toBeVisible();
    await waitFor(() => expect(canvas.queryByRole("button", { name: flow.save })).not.toBeInTheDocument());
    await expect(canvas.queryByRole("textbox", { name: /^Invoice name/ })).not.toBeInTheDocument();
  },
};

export const ReopenedDraft: Story = {
  args: { draft: { kind: "existing", invoiceId } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const name = await canvas.findByRole("textbox", { name: /^Invoice name/ });
    fireEvent.change(name, { target: { value: "Updated invoice" } });
    await userEvent.click(await canvas.findByRole("button", { name: flow.save }));
    await expect(await canvas.findByText(c.saved)).toBeVisible();
    await expect(writes).toHaveBeenCalledWith(expect.objectContaining({ method: "PATCH",
      command: expect.objectContaining({ expectedVersion: 1, values: expect.objectContaining({ details: expect.objectContaining({ name: "Updated invoice" }) }) }) }));
  },
};

export const PreviewSavedDraftFromMenu: Story = {
  args: { draft: { kind: "existing", invoiceId } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement), body = within(canvasElement.ownerDocument.body);
    const trigger = await canvas.findByRole("button", { name: /^Actions for/ });
    await expect(canvas.queryByRole("button", { name: previewCopy.preview })).not.toBeInTheDocument();
    await userEvent.click(trigger);
    await userEvent.click(await body.findByRole("menuitem", { name: previewCopy.preview }));
    await expect(args.onNavigate).toHaveBeenCalledWith(`/invoices/${invoiceId}/preview?workspace=${workspaceId}`);
    await expect(writes).not.toHaveBeenCalled();
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
export const SaveChangesBeforePreview: Story = {
  args: { draft: { kind: "existing", invoiceId } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement), body = within(canvasElement.ownerDocument.body);
    fireEvent.change(await canvas.findByRole("textbox", { name: /^Invoice name/ }), { target: { value: "Unsaved invoice" } });
    await userEvent.click(canvas.getByRole("button", { name: /^Actions for/ }));
    const preview = await body.findByRole("menuitem", { name: previewCopy.preview });
    await expect(preview).toHaveAttribute("aria-disabled", "true");
    await expect(preview).toHaveAttribute("title", previewCopy.saveBeforePreview);
    await expect(args.onNavigate).not.toHaveBeenCalled();
  },
};

export const ContinueAfterSave: Story = {
  args: { draft: { kind: "existing", invoiceId } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const name = await canvas.findByRole("textbox", { name: /^Invoice name/ });
    fireEvent.change(name, { target: { value: "Updated invoice" } });
    await userEvent.click(canvas.getByRole("button", { name: flow.continue.details }));
    await waitFor(() => expect(writes).toHaveBeenCalledOnce());
    await expect(writes).toHaveBeenCalledWith(expect.objectContaining({ method: "PATCH",
      command: expect.objectContaining({ expectedVersion: 1, values: expect.objectContaining({
        details: expect.objectContaining({ name: "Updated invoice" }),
      }) }) }));
    await waitFor(() => expect(args.onNavigate).toHaveBeenCalledWith(`/invoices/${invoiceId}/review`));
  },
};

export const ContinueSaveFails: Story = {
  args: { draft: { kind: "existing", invoiceId } },
  beforeEach: () => { writeFailure = 500; },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    fireEvent.change(await canvas.findByRole("textbox", { name: /^Invoice name/ }), { target: { value: "Unsaved invoice" } });
    await userEvent.click(canvas.getByRole("button", { name: flow.continue.details }));
    await expect(await canvas.findByText("Save failed.")).toBeVisible();
    await expect(args.onNavigate).not.toHaveBeenCalled();
  },
};

export const ContinueReadOnlyDraft: Story = {
  args: { draft: { kind: "existing", invoiceId } },
  beforeEach: () => { readOnly = true; },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: flow.continue.details }));
    await expect(args.onNavigate).toHaveBeenCalledWith(`/invoices/${invoiceId}/review`);
    await expect(writes).not.toHaveBeenCalled();
  },
};

export const NewLinkedJob: Story = {
  args: {
    draft: { kind: "new", customerId, parentType: "job", parentId: jobId, values, canCreate: true },
    linkedRecord: { record: { ...linked.stories.job, id: jobId, customer: { id: customerId, name: "Jordan Lee" } } },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: flow.save }));
    await expect(await canvas.findByText(c.saved)).toBeVisible();
    await expect(writes).toHaveBeenCalledWith(expect.objectContaining({ method: "POST",
      command: expect.objectContaining({ customerId, parentType: "job", parentId: jobId }) }));
  },
};

export const InvalidDraft: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    fireEvent.change(await canvas.findByRole("textbox", { name: /^Invoice name/ }), { target: { value: "" } });
    await userEvent.click(canvas.getByRole("button", { name: flow.save }));
    await expect(canvas.getByText(c.invalid)).toBeVisible();
    await expect(canvas.getByText(c.invalidName)).toBeVisible();
    await expect(writes).not.toHaveBeenCalled();
  },
};

export const UncertainCreateRetry: Story = {
  beforeEach: () => { writeFailure = 500; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    fireEvent.change(await canvas.findByRole("textbox", { name: /^Invoice name/ }), { target: { value: "Retained invoice" } });
    await userEvent.click(canvas.getByRole("button", { name: flow.save }));
    await expect(await canvas.findByText(c.uncertain)).toBeVisible();
    await expect(canvas.queryByRole("textbox", { name: /^Invoice name/ })).not.toBeInTheDocument();
    await expect(canvas.getByText("Retained invoice")).toBeVisible();
    await userEvent.click(await canvas.findByRole("button", { name: c.recoveryRetry }));
    await expect(await canvas.findByText(c.recoveryCreated(invoiceId))).toBeVisible();
    await expect(writes).toHaveBeenCalledTimes(2);
    await expect(writes.mock.calls[0]).toEqual(writes.mock.calls[1]);
  },
};

export const VersionConflict: Story = {
  args: { draft: { kind: "existing", invoiceId } },
  beforeEach: () => { writeFailure = 409; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const name = await canvas.findByRole("textbox", { name: /^Invoice name/ });
    fireEvent.change(name, { target: { value: "Retained invoice" } });
    await userEvent.click(canvas.getByRole("button", { name: flow.save }));
    await expect(await canvas.findByText(c.conflict)).toBeVisible();
    await expect(canvas.getByText("Retained invoice")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: flow.save })).not.toBeInTheDocument();
  },
};

export const ChangedRelationship: Story = {
  args: { draft: { kind: "existing", invoiceId } },
  beforeEach: () => { contextState = "changed"; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(c.stale)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: flow.save })).not.toBeInTheDocument();
    await expect(writes).not.toHaveBeenCalled();
  },
};

export const UnsavedNavigation: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    fireEvent.change(await canvas.findByRole("textbox", { name: /^Invoice name/ }), { target: { value: "Unsaved invoice" } });
    await userEvent.click(canvas.getByRole("button", { name: flow.backSelection }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await waitFor(() => expect(within(dialog).getByText(c.leaveDescription)).toBeVisible());
    await userEvent.click(within(dialog).getByRole("button", { name: c.stay }));
    await expect(args.onBack).not.toHaveBeenCalled();
    await expect(await canvas.findByRole("textbox", { name: /^Invoice name/ })).toHaveValue("Unsaved invoice");
  },
};

export const RecoverCancelled: Story = {
  beforeEach: async () => { await savePendingInvoice(pendingSubmission); },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(submissionId)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: c.recoveryResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: c.recoveryConfirm }));
    await expect(await canvas.findByText(c.recoveryCancelled)).toBeVisible();
    await expect(resolutions).toHaveBeenCalledWith(expect.objectContaining({ actorId: identity.userId, submissionId }));
    await expect(await listPendingInvoices(identity)).toHaveLength(0);
    await expect(writes).not.toHaveBeenCalled();
  },
};

export const PendingRecovery: Story = {
  beforeEach: async () => { await savePendingInvoice(pendingSubmission); },
};

export const ReloadRecovery: Story = {
  args: {
    identity: { userId: "storybook-invoice-rehearsal-owner", workspaceId },
    draft: { kind: "new", customerId, parentType: "customer", parentId: customerId,
      values: { ...values, paymentLink: "https://payments.example.test/recovery", details: { ...values.details, ownerId: "" } }, canCreate: true },
  },
  beforeEach: () => { writeFailure = 500; },
};

export const RecoverCreated: Story = {
  beforeEach: async () => {
    await savePendingInvoice(pendingSubmission);
    await savePendingInvoice({ ...pendingSubmission, userId: otherIdentity.userId });
    resolution = { state: "created", invoiceId };
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(submissionId)).toBeVisible();
    await expect(canvas.getAllByText(submissionId)).toHaveLength(1);
    await userEvent.click(canvas.getByRole("button", { name: c.recoveryResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: c.recoveryConfirm }));
    await expect(await canvas.findByText(c.recoveryCreated(invoiceId))).toBeVisible();
    await expect(args.onSaved).toHaveBeenCalledWith(invoiceId);
    await expect(await listPendingInvoices(identity)).toHaveLength(0);
    await expect(await listPendingInvoices(otherIdentity)).toHaveLength(1);
  },
};

export const RecoveryStorageUnavailable: Story = {
  beforeEach: () => {
    Object.defineProperty(indexedDB, "open", { configurable: true, value: () => { throw new Error("Storage unavailable"); } });
    return () => { Reflect.deleteProperty(indexedDB, "open"); };
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(c.recoveryUnavailable)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: flow.save })).not.toBeInTheDocument();
    await expect(writes).not.toHaveBeenCalled();
  },
};

export const RecoveryAccessRevoked: Story = {
  beforeEach: async () => { await savePendingInvoice(pendingSubmission); resolutionFailure = true; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: c.recoveryResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: c.recoveryConfirm }));
    await expect(await canvas.findByText(c.recoveryFailed)).toBeVisible();
    await expect(await listPendingInvoices(identity)).toHaveLength(1);
    await expect(canvas.queryByRole("button", { name: flow.save })).not.toBeInTheDocument();
  },
};

export const StorageFailureBeforeSend: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const save = await canvas.findByRole("button", { name: flow.save });
    Object.defineProperty(indexedDB, "open", { configurable: true, value: () => { throw new Error("Storage unavailable"); } });
    try {
      await userEvent.click(save);
      await expect(await canvas.findByText(c.recoveryUnavailable)).toBeVisible();
      await expect(writes).not.toHaveBeenCalled();
    } finally { Reflect.deleteProperty(indexedDB, "open"); }
  },
};

export const RetryAlreadyCancelled: Story = {
  beforeEach: async () => {
    await savePendingInvoice(pendingSubmission);
    writeFailure = 409; writeFailureCode = "cancelled";
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: c.recoveryRetry }));
    await expect(await canvas.findByText(c.recoveryCancelled)).toBeVisible();
    await expect(await listPendingInvoices(identity)).toHaveLength(0);
  },
};

export const InvalidStoredSubmission: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("button", { name: flow.save });
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("salesmora-invoice-recovery", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const key = [identity.userId, workspaceId, submissionId];
    const mutate = (operation: "put" | "delete") => new Promise<void>((resolve, reject) => {
      const tx = db.transaction("submissions", "readwrite");
      const store = tx.objectStore("submissions");
      if (operation === "put") store.put({ ...pendingSubmission, version: 2 }, key);
      else store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    try {
      await mutate("put");
      window.dispatchEvent(new Event("focus"));
      await expect(await canvas.findByText(c.recoveryUnavailable)).toBeVisible();
      await expect(canvas.queryByRole("button", { name: flow.save })).not.toBeInTheDocument();
      await expect(writes).not.toHaveBeenCalled();
    } finally { await mutate("delete"); db.close(); }
  },
};

export const RecoveryCleanupFailure: Story = {
  beforeEach: async () => { await savePendingInvoice(pendingSubmission); },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: c.recoveryResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    Object.defineProperty(indexedDB, "open", { configurable: true, value: () => { throw new Error("Storage unavailable"); } });
    try {
      await userEvent.click(within(dialog).getByRole("button", { name: c.recoveryConfirm }));
      await expect(await canvas.findByText(c.recoveryCleanupFailed)).toBeVisible();
    } finally { Reflect.deleteProperty(indexedDB, "open"); }
    await expect(await listPendingInvoices(identity)).toHaveLength(1);
    await userEvent.click(canvas.getByRole("button", { name: c.recoveryRetryStorage }));
    await expect(await canvas.findByText(submissionId)).toBeVisible();
  },
};
