import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { listPendingInvoices, removePendingInvoice, savePendingInvoice, type PendingInvoiceSubmission } from "../../invoices/invoice-draft-editor/invoice-draft-recovery";
import { invoiceRecoveryData as recovery } from "../../invoices/invoice-recovery/invoice-recovery.data";
import { InvoiceIntakeRoute } from "./invoice-intake-route";
import { invoiceIntakeStoryData as fixture } from "./invoice-intake-route.data";

const reads = fn();
const writes = fn();
const signals: AbortSignal[] = [];
const identity = { userId: "invoice-story-viewer", workspaceId: fixture.workspaceId };
const otherIdentity = { ...identity, userId: "invoice-story-other-viewer" };
const invoiceId = "00000000-0000-4000-8000-000000000106";
const submission: PendingInvoiceSubmission = {
  version: 1, userId: identity.userId, input: {
    workspaceId: identity.workspaceId, customerId: fixture.customer.id, parentType: "customer", parentId: fixture.customer.id,
    submissionId: "00000000-0000-4000-8000-000000000107",
    values: { details: { name: "Private invoice", recipientName: "", recipientEmail: "", serviceAddress: "", ownerId: "" },
      items: [], totals: { discount: { type: "none" }, taxRate: "0" },
      terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "" },
      scope: "", internalNotes: "Private recovery notes", paymentLink: "https://payments.example.test/private" },
  },
};
const conversion: PendingInvoiceSubmission = {
  version: 2, userId: identity.userId, input: {
    workspaceId: identity.workspaceId, submissionId: "00000000-0000-4000-8000-000000000108",
    estimateId: "00000000-0000-4000-8000-000000000109", expectedVersion: 2, snapshotHash: "a".repeat(64),
    customerId: fixture.customer.id, expectedCustomerVersion: 1, parentType: "customer",
    parentId: fixture.customer.id, expectedParentVersion: 1,
  },
};
async function clearFixtures() {
  for (const actor of [identity, otherIdentity]) {
    for (const record of await listPendingInvoices(actor)) await removePendingInvoice(record);
  }
}
let status = 200, malformed = false, resolution: "cancelled" | "created" | "duplicate" | "denied" = "cancelled";
const meta = {
  title: "Invoices/InvoiceIntakeRoute",
  component: InvoiceIntakeRoute,
  tags: ["!dev"],
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto max-w-6xl p-4 sm:p-8"><Story /></main>],
  args: { workspaceId: fixture.workspaceId, viewerId: "invoice-story-viewer",
    allowedKinds: ["customer", "job", "lead"], onContinue: fn(), onRecovered: fn() },
  beforeEach: async () => {
    await clearFixtures();
    status = 200; malformed = false; resolution = "cancelled"; reads.mockClear(); writes.mockClear(); signals.length = 0;
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const path = String(input);
      if (path === "/api/invoices/conversion" || path.startsWith("/api/invoices/conversion-operations/")) {
        if (init?.method !== "POST") throw new Error("Unexpected conversion recovery request.");
        writes({ path, body: JSON.parse(String(init.body)) });
        if (resolution === "denied") return Response.json({ error: "Access unavailable." }, { status: 404 });
        return Response.json(resolution === "created" ? { state: "created", invoiceId } : { state: resolution });
      }
      if (path === "/api/invoices" || path.startsWith("/api/invoices/creation-operations/")) {
        if (init?.method !== "POST") throw new Error("Unexpected invoice recovery request.");
        writes({ path, body: JSON.parse(String(init.body)) });
        if (resolution === "denied") return Response.json({ error: "Access unavailable." }, { status: 404 });
        if (path === "/api/invoices") return Response.json({ id: invoiceId, version: 1, updatedAt: "2026-01-01T00:00:00.000Z" });
        return Response.json(resolution === "created" ? { state: "created", invoiceId } : { state: "cancelled" });
      }
      if (!path.startsWith("/api/invoices/intake?")) return original(input, init);
      if (init?.method !== "GET") throw new Error("Invoice intake must not create a Draft.");
      reads(path);
      if (init.signal) signals.push(init.signal);
      if (status !== 200) return Response.json({ error: "Search unavailable." }, { status });
      if (malformed) return Response.json([{ kind: "customer", id: fixture.customer.id, customer: null }]);
      const url = new URL(path, "http://localhost");
      const records = url.searchParams.get("kind") === "customer"
        ? [{ kind: "customer", id: fixture.customer.id, customer: fixture.customer }]
        : url.searchParams.get("kind") === "job" ? [fixture.job] : [fixture.lead, fixture.missing];
      return Response.json(records.filter(record =>
        (!url.searchParams.get("customerId") || record.customer?.id === url.searchParams.get("customerId")) &&
        JSON.stringify(record).toLowerCase().includes((url.searchParams.get("q") ?? "").toLowerCase())));
    };
    return async () => { globalThis.fetch = original; await clearFixtures(); };
  },
} satisfies Meta<typeof InvoiceIntakeRoute>;
export default meta;
type Story = StoryObj<typeof meta>;

export const DirectCustomer: Story = {
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(c.getByRole("heading", { name: "Create invoice" })).toBeVisible();
    await expect(c.queryByRole("radio", { name: /Convert an estimate/ })).not.toBeInTheDocument();
    await userEvent.click(await c.findByRole("radio", { name: /No, choose/ }));
    await userEvent.click(await c.findByRole("radio", { name: /Jordan Lee/ }));
    await expect(args.onContinue).not.toHaveBeenCalled();
    await userEvent.click(c.getByRole("button", { name: "Continue to invoice details" }));
    await expect(args.onContinue).toHaveBeenCalledWith({ kind: "customer", id: fixture.customer.id, customer: fixture.customer });
    await expect(reads).toHaveBeenCalledWith(expect.stringContaining(`workspace=${fixture.workspaceId}&kind=customer`));
  },
};

export const CustomerProfileJob: Story = {
  args: { customer: fixture.customer },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(await c.findByRole("radio", { name: /Yes, connect/ }));
    await userEvent.click(await c.findByRole("radio", { name: /J-1048/ }));
    await expect(reads).toHaveBeenCalledWith(expect.stringContaining(`customerId=${fixture.customer.id}`));
    await userEvent.click(c.getByRole("button", { name: "Continue to invoice details" }));
    await expect(args.onContinue).toHaveBeenCalledWith(fixture.job);
  },
};

export const LinkedLead: Story = {
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(await c.findByRole("radio", { name: /Yes, connect/ }));
    await userEvent.click(c.getByRole("tab", { name: "Leads" }));
    await userEvent.click(await c.findByRole("radio", { name: /LD-2084/ }));
    await userEvent.click(c.getByRole("button", { name: "Continue to invoice details" }));
    await expect(args.onContinue).toHaveBeenCalledWith(fixture.lead);
  },
};

export const MissingCustomer: Story = {
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(await c.findByRole("radio", { name: /Yes, connect/ }));
    await userEvent.click(c.getByRole("tab", { name: "Leads" }));
    await userEvent.click(await c.findByRole("radio", { name: /LD-2085/ }));
    await expect(c.getByRole("button", { name: "Continue to invoice details" })).toBeDisabled();
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const AccessLost: Story = {
  beforeEach: () => { status = 404; },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(await c.findByRole("radio", { name: /No, choose/ }));
    await expect(await c.findByRole("alert")).toHaveTextContent("Access unavailable");
    await expect(c.getByRole("button", { name: "Continue to invoice details" })).toBeDisabled();
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const SearchRetry: Story = {
  beforeEach: () => { status = 500; },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(await c.findByRole("radio", { name: /No, choose/ }));
    await expect(await c.findByRole("alert")).toHaveTextContent("Search unavailable");
    status = 200;
    await userEvent.click(c.getByRole("button", { name: "Try again" }));
    await expect(await c.findByRole("radio", { name: /Jordan Lee/ })).toBeVisible();
  },
};

export const InvalidResponse: Story = {
  beforeEach: () => { malformed = true; },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(await c.findByRole("radio", { name: /No, choose/ }));
    await expect(await c.findByRole("alert")).toHaveTextContent("Records could not be loaded");
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const SearchCancellation: Story = {
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(await c.findByRole("radio", { name: /Yes, connect/ }));
    await c.findByRole("radio", { name: /J-1048/ });
    await userEvent.type(c.getByRole("searchbox", { name: "Search Jobs" }), "k");
    await waitFor(() => expect(signals[0].aborted).toBe(true));
    await expect(reads).toHaveBeenCalledWith(expect.stringContaining("q=k"));
  },
};

export const SelectionChanged: Story = {
  args: { selectionChanged: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("alert")).toHaveTextContent("Choose a record again");
  },
};

export const PendingWithoutAvailableSources: Story = {
  args: { allowedKinds: [] },
  beforeEach: async () => { await savePendingInvoice(submission); },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(await c.findByText(submission.input.submissionId)).toBeVisible();
    await expect(c.queryByText("Private recovery notes")).not.toBeInTheDocument();
    await expect(c.queryByText("Private invoice")).not.toBeInTheDocument();
    await expect(reads).not.toHaveBeenCalled();
    await userEvent.click(c.getByRole("button", { name: recovery.recoveryResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: recovery.recoveryConfirm }));
    await expect(await c.findByText(recovery.recoveryCancelled)).toBeVisible();
    await expect(await listPendingInvoices(identity)).toHaveLength(0);
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const ExistingInvoiceRecovered: Story = {
  beforeEach: async () => {
    await savePendingInvoice(submission);
    await savePendingInvoice({ ...submission, userId: otherIdentity.userId });
    resolution = "created";
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(await c.findAllByText(submission.input.submissionId)).toHaveLength(1);
    await userEvent.click(c.getByRole("button", { name: recovery.recoveryResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: recovery.recoveryConfirm }));
    await expect(await c.findByText(recovery.recoveryCreated(invoiceId))).toBeVisible();
    await expect(args.onRecovered).toHaveBeenCalledWith(invoiceId);
    await expect(c.queryByRole("radio", { name: /No, choose/ })).not.toBeInTheDocument();
    await expect(await listPendingInvoices(otherIdentity)).toHaveLength(1);
  },
};

export const RetryPendingSave: Story = {
  beforeEach: async () => { await savePendingInvoice(submission); },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(await c.findByRole("button", { name: recovery.recoveryRetry }));
    await expect(await c.findByText(recovery.recoveryCreated(invoiceId))).toBeVisible();
    await expect(writes).toHaveBeenCalledWith({ path: "/api/invoices",
      body: { ...submission.input, actorId: submission.userId } });
    await expect(args.onRecovered).toHaveBeenCalledWith(invoiceId);
    await expect(await listPendingInvoices(identity)).toHaveLength(0);
  },
};

export const RecoveryAccessLost: Story = {
  beforeEach: async () => { await savePendingInvoice(submission); resolution = "denied"; },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(await c.findByRole("button", { name: recovery.recoveryResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: recovery.recoveryConfirm }));
    await expect(await c.findByText(recovery.recoveryFailed)).toBeVisible();
    await expect(await listPendingInvoices(identity)).toHaveLength(1);
    await expect(args.onRecovered).not.toHaveBeenCalled();
    await expect(c.queryByRole("radio", { name: /No, choose/ })).not.toBeInTheDocument();
  },
};

export const RecoveryStorageUnavailable: Story = {
  beforeEach: () => {
    Object.defineProperty(indexedDB, "open", { configurable: true, value: () => { throw new Error("Storage unavailable"); } });
    return () => { Reflect.deleteProperty(indexedDB, "open"); };
  },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(await c.findByText(recovery.recoveryUnavailable)).toBeVisible();
    await expect(c.queryByRole("radio", { name: /No, choose/ })).not.toBeInTheDocument();
    await expect(reads).not.toHaveBeenCalled();
  },
};

export const ConversionDuplicateRecovery: Story = {
  beforeEach: async () => { await savePendingInvoice(conversion); resolution = "duplicate"; },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(await c.findByText(recovery.conversionEntry)).toBeVisible();
    await userEvent.click(c.getByRole("button", { name: recovery.conversionResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await expect(dialog).toHaveTextContent(recovery.conversionResolveDescription);
    await userEvent.click(within(dialog).getByRole("button", { name: recovery.recoveryConfirm }));
    await expect(await c.findByText(recovery.conversionDuplicate)).toBeVisible();
    await expect(writes).toHaveBeenCalledWith({
      path: `/api/invoices/conversion-operations/${conversion.input.submissionId}/resolve`,
      body: { ...conversion.input, actorId: conversion.userId },
    });
    await expect(args.onRecovered).not.toHaveBeenCalled();
    await expect(await listPendingInvoices(identity)).toHaveLength(0);
  },
};

export const ConversionRetryRecovery: Story = {
  beforeEach: async () => {
    await savePendingInvoice(conversion);
    await savePendingInvoice({ ...conversion, userId: otherIdentity.userId });
    resolution = "created";
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(await c.findByRole("button", { name: recovery.conversionRetry }));
    await expect(await c.findByText(recovery.recoveryCreated(invoiceId))).toBeVisible();
    await expect(writes).toHaveBeenCalledWith({ path: "/api/invoices/conversion",
      body: { ...conversion.input, actorId: conversion.userId } });
    await expect(args.onRecovered).toHaveBeenCalledWith(invoiceId);
    await expect(await listPendingInvoices(identity)).toHaveLength(0);
    await expect(await listPendingInvoices(otherIdentity)).toHaveLength(1);
  },
};

export const ConversionRecoveryAccessLost: Story = {
  beforeEach: async () => { await savePendingInvoice(conversion); resolution = "denied"; },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(await c.findByRole("button", { name: recovery.conversionResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: recovery.recoveryConfirm }));
    await expect(await c.findByText(recovery.recoveryFailed)).toBeVisible();
    await expect(await listPendingInvoices(identity)).toHaveLength(1);
    await expect(args.onRecovered).not.toHaveBeenCalled();
    await expect(c.queryByRole("radio", { name: /No, choose/ })).not.toBeInTheDocument();
  },
};

export const ConversionCancelledRecovery: Story = {
  beforeEach: async () => { await savePendingInvoice(conversion); await savePendingInvoice(submission); },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(await c.findByText(recovery.conversionEntry)).toBeVisible();
    await expect(c.getByText(recovery.recoveryEntry)).toBeVisible();
    await expect(removePendingInvoice({ ...conversion, input: { ...conversion.input, snapshotHash: "b".repeat(64) } })).rejects.toThrow();
    await expect(savePendingInvoice({ ...submission, input: { ...submission.input,
      submissionId: conversion.input.submissionId } })).rejects.toThrow();
    await userEvent.click(c.getByRole("button", { name: recovery.conversionResolve }));
    const dialog = within(canvasElement.ownerDocument.body).getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: recovery.recoveryConfirm }));
    await expect(await c.findByText(recovery.recoveryCancelled)).toBeVisible();
    await expect(await listPendingInvoices(identity)).toEqual([submission]);
    await expect(args.onRecovered).not.toHaveBeenCalled();
  },
};

export const RecoveryIntegration: Story = {
  args: { workspaceId: "00000000-0000-4000-8000-000000000004",
    viewerId: "storybook-invoice-rehearsal-owner", allowedKinds: [] },
};
