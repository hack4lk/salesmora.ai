import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, userEvent, waitFor, within } from "storybook/test";
import { invoiceCreationFlowData as flow } from "../invoice-creation-flow/invoice-creation-flow.data";
import { invoiceDraftEditorData as editor } from "../invoice-draft-editor/invoice-draft-editor.data";
import { listPendingInvoices, removePendingInvoice, savePendingInvoice, type PendingInvoiceSubmission } from "../invoice-draft-editor/invoice-draft-recovery";
import { InvoiceCreatePage } from "./invoice-create-page";
import { invoiceCreatePageData as c, invoiceCreatePageStoryData as fixture } from "./invoice-create-page.data";
import { invoiceRecoveryData as recovery } from "../invoice-recovery/invoice-recovery.data";
import { estimateItemsEditorData as sharedItems } from "../../estimates/estimate-items-editor/estimate-items-editor.data";
import { copy as materialPickerCopy } from "../../materials/material-picker/material-picker.data";
import { invoiceItemsEditorData as invoiceItems } from "../invoice-items-editor/invoice-items-editor.data";
import { documentIntakeData as intake } from "../../documents/document-intake/document-intake.data";

const identity = { userId: fixture.userId, workspaceId: fixture.workspaceId };
const values = {
  details: { name: "Existing invoice", recipientName: fixture.customer.name, recipientEmail: fixture.customer.email,
    serviceAddress: fixture.customer.serviceAddress, ownerId: fixture.userId },
  items: [], totals: { discount: { type: "none" as const }, taxRate: "0" },
  terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "" },
  scope: "", internalNotes: "", paymentLink: "",
};
const submission: PendingInvoiceSubmission = {
  version: 1, userId: fixture.userId, input: { workspaceId: fixture.workspaceId, customerId: fixture.customer.id,
    parentType: "customer", parentId: fixture.customer.id, submissionId: fixture.submissionId, values },
};
const writes = fn(), contextReads = fn(), seedReads = fn();
const conversionWrites = fn();
const estimateId = "00000000-0000-4000-8000-000000000110";
const conversionReview = { workspaceId: fixture.workspaceId, estimateId, number: "EST-2048", revision: 2,
  name: "Accepted kitchen work", totalCents: 100000, expectedVersion: 3, snapshotHash: "a".repeat(64),
  customer: { id: fixture.customer.id, name: fixture.customer.name }, expectedCustomerVersion: 4,
  parentType: "customer", parentId: fixture.customer.id, expectedParentVersion: 4, customerAssociationUnverified: true };
let seedStatus = 200, mismatch = false, firstSaveFails = false, archived = false, reopenStatus = 200, readStatus = 200, holdSeed = false;
let reviewStatus = 200, badReview = false, changedCustomer = false, verifiedCustomer = false;
let conversionOutcome: "created" | "duplicate" | "lost" | "stale" = "created";
let holdConversion = false, releaseConversion: (() => void) | undefined;
let seedSignal: AbortSignal | undefined;
let catalogPriceVisible = true;
let catalogQuery = "";
async function clearFixtures() {
  for (const record of await listPendingInvoices(identity)) await removePendingInvoice(record);
}
const meta = {
  title: "Invoices/InvoiceCreatePage",
  component: InvoiceCreatePage,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto max-w-6xl p-4 sm:p-8"><Story /></main>],
  args: { identity, allowedKinds: ["customer", "job", "lead"], onNavigate: fn(), onSaved: fn() },
  beforeEach: async () => {
    await clearFixtures();
    seedStatus = 200; mismatch = false; firstSaveFails = false; archived = false; reopenStatus = 200; readStatus = 200; holdSeed = false; seedSignal = undefined;
    reviewStatus = 200; badReview = false; changedCustomer = false; verifiedCustomer = false; conversionOutcome = "created";
    holdConversion = false; releaseConversion = undefined;
    catalogPriceVisible = true; catalogQuery = "";
    writes.mockClear(); contextReads.mockClear(); seedReads.mockClear(); conversionWrites.mockClear();
    const original = globalThis.fetch;
    let saved = structuredClone(values);
    let parent = { customerId: fixture.customer.id, parentType: "customer", parentId: fixture.customer.id };
    globalThis.fetch = async (input, init) => {
      const path = String(input), url = new URL(path, "http://localhost");
      if (url.pathname === "/api/materials") {
        catalogQuery = url.searchParams.get("q") ?? "";
        const material = { id: "00000000-0000-4000-8000-000000000120", name: "Copper pipe",
          sku: "CU-34", unit: "ft", category: "Pipe", supplier: "Fictional Supply",
          costCents: null, priceCents: catalogPriceVisible ? 520 : null, marginPercent: null,
          notes: "", imageUrl: "", sourceUrl: "", status: "active", archived: false, version: 1,
          updatedAt: "2026-01-01T00:00:00.000Z", proposedByName: null, rejectionReason: "", duplicateOf: null };
        const rows = catalogQuery.toLowerCase().includes("cu-34") ? [material] : [];
        return Response.json({ rows, total: rows.length, page: 1, pageSize: 25,
          options: { categories: ["Pipe"], suppliers: ["Fictional Supply"] }, pendingProposals: 0,
          canManage: false, canPropose: false, canExport: false, canViewPrices: catalogPriceVisible, canViewCosts: false });
      }
      if (url.pathname === "/api/invoices/conversion/search") {
        return Response.json([{ kind: "estimate", id: estimateId, number: "EST-2048", name: "Accepted kitchen work",
          status: "accepted", revision: 2, totalCents: 100000, customer: fixture.customer }]);
      }
      if (url.pathname === `/api/invoices/conversion/${estimateId}/review`) {
        if (reviewStatus !== 200) return Response.json({ error: "Review unavailable." }, { status: reviewStatus });
        return Response.json(badReview ? { ...conversionReview, estimateId: fixture.invoiceId }
          : changedCustomer ? { ...conversionReview, customer: { ...conversionReview.customer, name: "Changed customer" } }
            : { ...conversionReview, customerAssociationUnverified: !verifiedCustomer });
      }
      if (url.pathname === "/api/invoices/conversion" && init?.method === "POST") {
        conversionWrites(JSON.parse(String(init.body)));
        if (holdConversion) await new Promise<void>(resolve => { releaseConversion = resolve; });
        if (conversionOutcome === "lost") throw new Error("Connection lost");
        if (conversionOutcome === "stale") return Response.json({ error: "Review changed.", code: "conflict" }, { status: 409 });
        return Response.json(conversionOutcome === "duplicate" ? { state: "duplicate" } : { state: "created", invoiceId: fixture.invoiceId });
      }
      if (url.pathname.startsWith("/api/invoices/conversion-operations/") && init?.method === "POST") {
        conversionWrites(JSON.parse(String(init.body)));
        return Response.json(conversionOutcome === "lost" ? { state: "created", invoiceId: fixture.invoiceId } : { state: "cancelled" });
      }
      if (url.pathname === "/api/invoices/intake") {
        const records = url.searchParams.get("kind") === "customer"
          ? [{ kind: "customer", id: fixture.customer.id, customer: fixture.customer }]
          : url.searchParams.get("kind") === "job" ? [fixture.job] : [fixture.lead];
        return Response.json(records);
      }
      if (url.pathname === "/api/invoices/creation-seed") {
        seedReads(path);
        if (holdSeed) {
          seedSignal = init?.signal ?? undefined;
          return new Promise<Response>((_, reject) => seedSignal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true }));
        }
        if (seedStatus !== 200) return Response.json({ error: "Selection unavailable.", code: "stale_context" }, { status: seedStatus });
        const type = url.searchParams.get("parentType");
        const source = type === "job" ? fixture.job : type === "lead" ? fixture.lead : { kind: "customer", id: fixture.customer.id, number: "C-0001",
          name: fixture.customer.name, status: "Active", customer: fixture.customer };
        return Response.json({ workspaceId: fixture.workspaceId, customerId: fixture.customer.id,
          parent: { type: source.kind, id: mismatch ? fixture.lead.id : source.id, number: source.number,
            name: source.name, status: source.status, service: "", customer: { id: fixture.customer.id, name: fixture.customer.name },
            contactName: fixture.customer.name, recipientEmail: fixture.customer.email, serviceAddress: fixture.customer.serviceAddress },
          members: [{ id: fixture.userId, name: "Alex Morgan" }] });
      }
      if (url.pathname === `/api/invoices/${fixture.invoiceId}/editor-context`) {
        contextReads(path);
        if (reopenStatus !== 200) return Response.json({ error: "Access unavailable." }, { status: reopenStatus });
        return Response.json({ workspaceId: fixture.workspaceId, invoiceId: fixture.invoiceId,
          parent: archived ? null : { type: "customer", id: fixture.customer.id, number: "C-0001",
            name: fixture.customer.name, status: "Active", service: "", customer: { id: fixture.customer.id, name: fixture.customer.name },
            contactName: fixture.customer.name, recipientEmail: fixture.customer.email, serviceAddress: fixture.customer.serviceAddress },
          members: archived ? [] : [{ id: fixture.userId, name: "Alex Morgan" }] });
      }
      if (url.pathname === "/api/invoices" && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        writes(body);
        if (firstSaveFails) { firstSaveFails = false; return Response.json({ error: "Save unavailable." }, { status: 500 }); }
        saved = body.values;
        parent = { customerId: body.customerId, parentType: body.parentType, parentId: body.parentId };
        return Response.json({ id: fixture.invoiceId, version: 1, updatedAt: "2026-01-01T00:00:00.000Z" });
      }
      if (url.pathname === `/api/invoices/${fixture.invoiceId}` && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        writes(body);
        saved = body.values;
        return Response.json({ id: fixture.invoiceId, version: 2, updatedAt: "2026-01-01T00:00:00.000Z" });
      }
      if (url.pathname === `/api/invoices/${fixture.invoiceId}`) return readStatus !== 200
        ? Response.json({ error: "Draft unavailable." }, { status: readStatus })
        : Response.json({ id: fixture.invoiceId, version: 1, updatedAt: "2026-01-01T00:00:00.000Z", ...parent,
          values: saved, canEdit: !archived, contextState: archived ? "changed" : "ready" });
      if (url.pathname.endsWith("/resolve") && init?.method === "POST") {
        return Response.json({ state: "created", invoiceId: fixture.invoiceId });
      }
      return original(input, init);
    };
    return async () => { globalThis.fetch = original; await clearFixtures(); };
  },
} satisfies Meta<typeof InvoiceCreatePage>;
export default meta;
type Story = StoryObj<typeof meta>;

async function selectCustomer(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByRole("radio", { name: /No, choose/ }));
  await userEvent.click(await canvas.findByRole("radio", { name: /Jordan Lee/ }));
  await userEvent.click(canvas.getByRole("button", { name: "Continue to invoice details" }));
}

async function selectEstimate(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByRole("radio", { name: /Convert an estimate/ }));
  await userEvent.click(await canvas.findByRole("radio", { name: /EST-2048/ }));
}

export const ConvertAcceptedEstimate: Story = {
  args: { canConvert: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectEstimate(canvasElement);
    await expect(await canvas.findByText(intake.unverifiedCustomer)).toBeVisible();
    await expect(conversionWrites).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: intake.convertDraft }));
    await expect(await canvas.findByRole("textbox", { name: /^Invoice name/ })).toHaveValue("Existing invoice");
    await expect(conversionWrites).toHaveBeenCalledWith(expect.objectContaining({
      actorId: fixture.userId, workspaceId: fixture.workspaceId, estimateId, expectedVersion: 3,
      snapshotHash: "a".repeat(64), customerId: fixture.customer.id, expectedCustomerVersion: 4,
      parentType: "customer", parentId: fixture.customer.id, expectedParentVersion: 4,
    }));
    await expect(await listPendingInvoices(identity)).toHaveLength(0);
  },
};

export const CreateInvoiceFromCustomerMaterials: Story = {
  args: { canBrowseMaterials: true, canViewMaterialPrices: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectCustomer(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: sharedItems.addMaterial }));
    const search = canvas.getByRole("combobox", { name: materialPickerCopy.label });
    fireEvent.change(search, { target: { value: "CU-34" } });
    await waitFor(() => expect(catalogQuery).toBe("CU-34"));
    const option = await canvas.findByRole("option", { name: /Copper pipe/ });
    await expect(option).toHaveTextContent("$5.20");
    await userEvent.click(option);
    await expect(canvas.getByRole("textbox", { name: sharedItems.descriptionLabel })).toHaveValue("Copper pipe");
    await expect(canvas.getByRole("textbox", { name: sharedItems.unitPrice })).toHaveValue("5.20");
    await expect(canvas.getByText(invoiceItems.catalogSnapshot)).toBeVisible();
    await expect(catalogQuery).toBe("CU-34");
  },
};

export const CreateInvoiceFromCustomerWithoutCatalogPrices: Story = {
  args: { canBrowseMaterials: true, canViewMaterialPrices: false },
  beforeEach: () => { catalogPriceVisible = false; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectCustomer(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: sharedItems.addMaterial }));
    await expect(canvas.getByText(invoiceItems.catalogNoPrices)).toBeVisible();
    const search = canvas.getByRole("combobox", { name: materialPickerCopy.label });
    fireEvent.change(search, { target: { value: "CU-34" } });
    await waitFor(() => expect(catalogQuery).toBe("CU-34"));
    const option = await canvas.findByRole("option", { name: /Copper pipe/ });
    await expect(option).not.toHaveTextContent("$5.20");
    await userEvent.click(option);
    await expect(canvas.getByRole("textbox", { name: sharedItems.unitPrice })).toHaveValue("");
    await expect(canvas.getByText(sharedItems.catalogMissingPrice)).toBeVisible();
    await expect(catalogQuery).toBe("CU-34");
  },
};

export const ConvertVerifiedEstimate: Story = {
  tags: ["!dev"], args: { canConvert: true },
  beforeEach: () => { verifiedCustomer = true; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectEstimate(canvasElement);
    await expect(await canvas.findByText(`Customer: ${fixture.customer.name}`)).toBeVisible();
    await expect(canvas.queryByText(intake.unverifiedCustomer)).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: intake.convertDraft }));
    await expect(await canvas.findByRole("textbox", { name: /^Invoice name/ })).toHaveValue("Existing invoice");
  },
};

export const ConversionChangedCustomer: Story = {
  tags: ["!dev"], args: { canConvert: true },
  beforeEach: () => { changedCustomer = true; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectEstimate(canvasElement);
    await expect(await canvas.findByText(intake.reviewChanged)).toBeVisible();
    await expect(canvas.getByRole("button", { name: intake.convertDraft })).toBeDisabled();
    await expect(conversionWrites).not.toHaveBeenCalled();
  },
};

export const ConversionLostResponse: Story = {
  tags: ["!dev"], args: { canConvert: true },
  beforeEach: () => { conversionOutcome = "lost"; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectEstimate(canvasElement);
    await canvas.findByText(intake.unverifiedCustomer);
    await userEvent.click(await canvas.findByRole("button", { name: intake.convertDraft }));
    await expect(await canvas.findByText(c.conversionUncertain)).toBeVisible();
    await expect(await listPendingInvoices(identity)).toHaveLength(1);
    await userEvent.click(await canvas.findByRole("button", { name: recovery.conversionResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: recovery.recoveryConfirm }));
    await expect(await canvas.findByRole("textbox", { name: /^Invoice name/ })).toHaveValue("Existing invoice");
    await expect(conversionWrites).toHaveBeenCalledTimes(2);
    await expect(conversionWrites.mock.calls[0]).toEqual(conversionWrites.mock.calls[1]);
    await expect(await listPendingInvoices(identity)).toHaveLength(0);
  },
};

export const ConversionDuplicate: Story = {
  tags: ["!dev"], args: { canConvert: true },
  beforeEach: () => { conversionOutcome = "duplicate"; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectEstimate(canvasElement);
    await canvas.findByText(intake.unverifiedCustomer);
    await userEvent.click(await canvas.findByRole("button", { name: intake.convertDraft }));
    await expect(await canvas.findByText(c.conversionDuplicate)).toBeVisible();
    await expect(contextReads).not.toHaveBeenCalled();
    await expect(await listPendingInvoices(identity)).toHaveLength(0);
  },
};

export const ConversionStaleReview: Story = {
  tags: ["!dev"], args: { canConvert: true },
  beforeEach: () => { conversionOutcome = "stale"; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectEstimate(canvasElement);
    await canvas.findByText(intake.unverifiedCustomer);
    await userEvent.click(await canvas.findByRole("button", { name: intake.convertDraft }));
    await expect(await canvas.findByText(c.conversionUncertain)).toBeVisible();
    await userEvent.click(await canvas.findByRole("button", { name: recovery.conversionResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: recovery.recoveryConfirm }));
    await expect(await canvas.findByText(recovery.recoveryCancelled)).toBeVisible();
    await expect(contextReads).not.toHaveBeenCalled();
  },
};

export const ConversionInvalidReview: Story = {
  tags: ["!dev"], args: { canConvert: true },
  beforeEach: () => { badReview = true; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectEstimate(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent(intake.reviewChanged);
    await expect(canvas.getByRole("button", { name: intake.convertDraft })).toBeDisabled();
    await expect(conversionWrites).not.toHaveBeenCalled();
  },
};

export const ConversionReviewAccessLost: Story = {
  tags: ["!dev"], args: { canConvert: true },
  beforeEach: () => { reviewStatus = 404; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectEstimate(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent(intake.reviewUnavailable);
    await expect(canvas.getByRole("button", { name: intake.convertDraft })).toBeDisabled();
    await expect(conversionWrites).not.toHaveBeenCalled();
  },
};

export const ConversionStorageUnavailable: Story = {
  tags: ["!dev"], args: { canConvert: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectEstimate(canvasElement);
    await canvas.findByText(intake.unverifiedCustomer);
    Object.defineProperty(indexedDB, "open", { configurable: true, value: () => { throw new Error("Storage unavailable"); } });
    try {
      await userEvent.click(canvas.getByRole("button", { name: intake.convertDraft }));
      await expect(await canvas.findByText(c.conversionStorageFailed)).toBeVisible();
      await expect(conversionWrites).not.toHaveBeenCalled();
    } finally { Reflect.deleteProperty(indexedDB, "open"); }
  },
};

export const ConversionPendingConfirmation: Story = {
  tags: ["!dev"], args: { canConvert: true },
  beforeEach: () => { holdConversion = true; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectEstimate(canvasElement);
    await canvas.findByText(intake.unverifiedCustomer);
    await userEvent.click(canvas.getByRole("button", { name: intake.convertDraft }));
    await waitFor(() => expect(conversionWrites).toHaveBeenCalledTimes(1));
    await expect(canvas.getByText(intake.conversionCreating)).toBeVisible();
    await expect(canvas.getByRole("button", { name: intake.convertDraft })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: intake.startOver })).toBeDisabled();
    await new Promise(resolve => setTimeout(resolve, 200));
    await expect(canvas.queryByRole("button", { name: recovery.conversionResolve })).not.toBeInTheDocument();
    const records = await listPendingInvoices(identity);
    await expect(records).toHaveLength(1);
    await expect(records[0].input.submissionId).toBe(conversionWrites.mock.calls[0][0].submissionId);
    releaseConversion?.();
    await expect(await canvas.findByRole("textbox", { name: /^Invoice name/ })).toHaveValue("Existing invoice");
  },
};

export const CustomerToSavedDraft: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await selectCustomer(canvasElement);
    const name = await canvas.findByRole("textbox", { name: /^Invoice name/ });
    await expect(canvas.getByRole("textbox", { name: /^Recipient name/ })).toHaveValue(fixture.customer.name);
    await expect(canvas.getByRole("textbox", { name: /^Recipient email/ })).toHaveValue(fixture.customer.email);
    await expect(seedReads).toHaveBeenCalledWith(expect.stringContaining(`workspace=${fixture.workspaceId}&customerId=${fixture.customer.id}&parentType=customer&parentId=${fixture.customer.id}`));
    await userEvent.type(name, "Kitchen invoice");
    await userEvent.click(canvas.getByRole("button", { name: flow.save }));
    await expect(await canvas.findByText(editor.saved)).toBeVisible();
    await expect(writes).toHaveBeenCalledWith(expect.objectContaining({ actorId: fixture.userId, customerId: fixture.customer.id,
      parentType: "customer", parentId: fixture.customer.id, values: expect.objectContaining({ details: expect.objectContaining({ name: "Kitchen invoice" }) }) }));
    await waitFor(() => expect(args.onSaved).toHaveBeenCalledWith(fixture.invoiceId));
  },
};

export const LinkedJobAndUnsavedChanges: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("radio", { name: /Yes, connect/ }));
    await userEvent.click(await canvas.findByRole("radio", { name: /J-1048/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Continue to invoice details" }));
    fireEvent.change(await canvas.findByRole("textbox", { name: /^Invoice name/ }), { target: { value: "Unsaved" } });
    await expect(canvas.getByText("Job · J-1048")).toBeVisible();
    await expect(seedReads).toHaveBeenCalledWith(expect.stringContaining(`parentType=job&parentId=${fixture.job.id}`));
    await userEvent.click(canvas.getByRole("button", { name: flow.backSelection }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: editor.stay }));
    await expect(await canvas.findByRole("textbox", { name: /^Invoice name/ })).toHaveValue("Unsaved");
  },
};

export const LinkedLead: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("radio", { name: /Yes, connect/ }));
    await userEvent.click(canvas.getByRole("tab", { name: "Leads" }));
    await userEvent.click(await canvas.findByRole("radio", { name: /LD-2084/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Continue to invoice details" }));
    await expect(await canvas.findByRole("textbox", { name: /^Invoice name/ })).toHaveValue("");
    await expect(canvas.getByText("Lead · LD-2084")).toBeVisible();
    await expect(seedReads).toHaveBeenCalledWith(expect.stringContaining(`parentType=lead&parentId=${fixture.lead.id}`));
  },
};

export const StaleSelection: Story = {
  beforeEach: () => { seedStatus = 409; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectCustomer(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Choose a record again");
    await expect(writes).not.toHaveBeenCalled();
  },
};

export const InvalidSeed: Story = {
  beforeEach: () => { mismatch = true; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectCustomer(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent(c.loadFailed);
    await expect(canvas.getByRole("button", { name: c.retry })).toBeVisible();
    await expect(writes).not.toHaveBeenCalled();
  },
};

export const RetrySeed: Story = {
  beforeEach: () => { seedStatus = 500; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectCustomer(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Selection unavailable");
    seedStatus = 200;
    await userEvent.click(canvas.getByRole("button", { name: c.retry }));
    await expect(await canvas.findByRole("textbox", { name: /^Invoice name/ })).toBeVisible();
  },
};

export const CancelSeedRequest: Story = {
  beforeEach: () => { holdSeed = true; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectCustomer(canvasElement);
    await expect(canvas.getByRole("status")).toHaveTextContent(c.loading);
    await userEvent.click(canvas.getByRole("button", { name: c.back }));
    await expect(seedSignal?.aborted).toBe(true);
    await expect(canvas.getByRole("heading", { name: "Create invoice" })).toBeVisible();
    await expect(writes).not.toHaveBeenCalled();
  },
};

export const RecoverBeforeSelection: Story = {
  args: { allowedKinds: [] },
  beforeEach: async () => { await savePendingInvoice(submission); },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: editor.recoveryResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: editor.recoveryConfirm }));
    await expect(await canvas.findByRole("textbox", { name: /^Invoice name/ })).toHaveValue("Existing invoice");
    await expect(contextReads).toHaveBeenCalledWith(expect.stringContaining(`workspace=${fixture.workspaceId}`));
    await expect(args.onSaved).not.toHaveBeenCalled();
    fireEvent.change(canvas.getByRole("textbox", { name: /^Invoice name/ }), { target: { value: "Updated recovered invoice" } });
    await userEvent.click(canvas.getByRole("button", { name: flow.save }));
    await expect(await canvas.findByText(editor.saved)).toBeVisible();
    await expect(writes).toHaveBeenCalledWith(expect.objectContaining({ actorId: fixture.userId, workspaceId: fixture.workspaceId,
      expectedVersion: 1, values: expect.objectContaining({ details: expect.objectContaining({ name: "Updated recovered invoice" }) }) }));
    await waitFor(() => expect(args.onSaved).toHaveBeenCalledWith(fixture.invoiceId));
  },
};

export const RecoverAfterUncertainSave: Story = {
  beforeEach: () => { firstSaveFails = true; },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await selectCustomer(canvasElement);
    await userEvent.type(await canvas.findByRole("textbox", { name: /^Invoice name/ }), "Pending invoice");
    await userEvent.click(canvas.getByRole("button", { name: flow.save }));
    await expect(await canvas.findByText(editor.uncertain)).toBeVisible();
    await userEvent.click(await canvas.findByRole("button", { name: editor.recoveryRetry }));
    await expect(await canvas.findByRole("textbox", { name: /^Invoice name/ })).toHaveValue("Pending invoice");
    await expect(writes).toHaveBeenCalledTimes(2);
    await expect(writes.mock.calls[0]).toEqual(writes.mock.calls[1]);
    await expect(args.onSaved).not.toHaveBeenCalled();
  },
};

export const RecoverArchivedCustomer: Story = {
  args: { allowedKinds: [] },
  beforeEach: async () => { archived = true; await savePendingInvoice(submission); },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: editor.recoveryResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: editor.recoveryConfirm }));
    await expect(await canvas.findByText(editor.stale)).toBeVisible();
    await expect(canvas.getByText("Existing invoice")).toBeVisible();
    await expect(canvas.queryByRole("textbox", { name: /^Invoice name/ })).not.toBeInTheDocument();
  },
};

export const OpenExistingReadOnly: Story = {
  args: { initialInvoiceId: fixture.invoiceId, allowedKinds: [], onExit: fn() },
  beforeEach: () => { archived = true; },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(editor.stale)).toBeVisible();
    await expect(canvas.getByText("Existing invoice")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: flow.save })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: flow.backSelection }));
    await expect(args.onExit).toHaveBeenCalled();
  },
};

export const ReopenAccessFailure: Story = {
  beforeEach: async () => { reopenStatus = 404; await savePendingInvoice(submission); },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: editor.recoveryResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: editor.recoveryConfirm }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Access unavailable.");
    await expect(canvas.getByText(c.recoveredId(fixture.invoiceId))).toBeVisible();
    reopenStatus = 200;
    await userEvent.click(canvas.getByRole("button", { name: c.retry }));
    await expect(await canvas.findByRole("textbox", { name: /^Invoice name/ })).toHaveValue("Existing invoice");
  },
};

export const RetryDraftRead: Story = {
  beforeEach: async () => { readStatus = 404; await savePendingInvoice(submission); },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: editor.recoveryResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: editor.recoveryConfirm }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Draft unavailable.");
    await expect(canvas.getByText(editor.loadId(fixture.invoiceId))).toBeVisible();
    readStatus = 200;
    await userEvent.click(canvas.getByRole("button", { name: editor.loadRetry }));
    await expect(await canvas.findByRole("textbox", { name: /^Invoice name/ })).toHaveValue("Existing invoice");
  },
};

export const BrowserRehearsal: Story = {
  tags: ["!dev"],
  args: { identity: { userId: "storybook-invoice-rehearsal-owner", workspaceId: "00000000-0000-4000-8000-000000000004" } },
};

export const BrowserConversionRehearsal: Story = {
  tags: ["!dev"],
  args: { ...BrowserRehearsal.args, canConvert: true },
};
