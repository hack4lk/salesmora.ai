import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { getRouter } from "@storybook/nextjs-vite/navigation.mock";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { invoiceDraftListData as list, invoiceDraftListStoryData as fixture } from "../invoice-draft-list/invoice-draft-list.data";
import { InvoiceAppRoute } from "../invoice-app-route/invoice-app-route";
import { InvoiceDraftListPage } from "./invoice-draft-list-page";
import { removePendingInvoice, savePendingInvoice, type PendingInvoiceSubmission } from "../invoice-draft-editor/invoice-draft-recovery";
import { invoiceRecoveryData as recovery } from "../invoice-recovery/invoice-recovery.data";
import { removePendingIssuance, savePendingIssuance } from "../invoice-review-page/invoice-issuance-recovery";
import { invoiceReviewPageData as review } from "../invoice-review-page/invoice-review-page.data";

const identity = { userId: "invoice-list-story-user", workspaceId: "00000000-0000-4000-8000-000000000101" };
const recoveredInvoiceId = "00000000-0000-4000-8000-000000000301";
const recoveredOpen = fn();
const pendingSubmission: PendingInvoiceSubmission = {
  version: 1, userId: identity.userId, input: {
    workspaceId: identity.workspaceId, customerId: "00000000-0000-4000-8000-000000000302",
    parentType: "customer", parentId: "00000000-0000-4000-8000-000000000302",
    submissionId: "00000000-0000-4000-8000-000000000303",
    values: {
      details: { name: "Recovered invoice", recipientName: "Jordan Lee", recipientEmail: "jordan@example.test",
        serviceAddress: "18 Maple Street", ownerId: identity.userId },
      items: [], totals: { discount: { type: "none" }, taxRate: "0" },
      terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "" },
      scope: "", internalNotes: "", paymentLink: "",
    },
  },
};
const requests = fn();
let status = 200, malformed = false, mismatch = false, empty = false, shrink = false, holdFirst = false, longNames = false;
let releaseFirst: (() => void) | undefined, firstSignal: AbortSignal | undefined;
const meta = {
  title: "Invoices/InvoiceDraftListPage",
  component: InvoiceAppRoute,
  parameters: { layout: "fullscreen", nextjs: { appDirectory: true, navigation: { pathname: "/invoices" } } },
  decorators: [Story => <main className="mx-auto max-w-7xl bg-canvas p-4 sm:p-8"><Story /></main>],
  args: { identity, canCreate: true, canConvert: false, canRecordPayments: false, mode: "list", allowedKinds: ["customer", "job", "lead"] },
  beforeEach: () => {
    requests.mockClear(); status = 200; malformed = false; mismatch = false; empty = false; shrink = false; holdFirst = false; longNames = false;
    releaseFirst = undefined; firstSignal = undefined;
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/invoices" && init?.method === "POST") {
        return Response.json({ id: recoveredInvoiceId, version: 1, updatedAt: "2026-11-29T10:00:00.000Z" });
      }
      if (url.pathname !== "/api/invoices" || init?.method !== "GET") return original(input, init);
      requests(String(input));
      if (status !== 200) return Response.json({ error: "List unavailable." }, { status });
      if (malformed) return Response.json({ rows: "invalid" });
      const query = { workspaceId: mismatch ? "00000000-0000-4000-8000-000000000999" : url.searchParams.get("workspace"),
        search: url.searchParams.get("search"), parent: url.searchParams.get("parent"),
        page: Number(url.searchParams.get("page")), pageSize: Number(url.searchParams.get("pageSize")) };
      const source = longNames ? [{ ...fixture.rows[0], name: "Long".repeat(30), customerName: "Customer".repeat(20),
        parent: { type: "job" as const, label: "Job · ".concat("1234567890".repeat(12)) } }] : fixture.rows;
      const matching = empty ? [] : source.filter(row => row.name.toLowerCase().includes((query.search ?? "").toLowerCase()) &&
        (query.parent === "all" || row.parent?.type === query.parent));
      const total = shrink && query.page === 1 ? 30 : matching.length;
      const rows = query.page > 1 ? [] : matching;
      if (holdFirst && query.search === "" && !releaseFirst) {
        firstSignal = init?.signal ?? undefined;
        return new Promise<Response>(resolve => { releaseFirst = () => resolve(Response.json({ query, rows, total })); });
      }
      return Response.json({ query, rows, total });
    };
    return () => { globalThis.fetch = original; };
  },
} satisfies Meta<typeof InvoiceAppRoute>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Drafts: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("button", { name: list.openLabel(fixture.rows[0].name) })).toBeVisible();
    await expect(requests).toHaveBeenCalledWith(expect.stringContaining(`workspace=${identity.workspaceId}`));
    await userEvent.click(canvas.getByRole("button", { name: list.recover }));
    await expect(await canvas.findByText(recovery.recoveryNone)).toBeVisible();
    await expect(getRouter().push).not.toHaveBeenCalledWith("/invoices/new");
    await userEvent.click(canvas.getByRole("button", { name: list.openLabel(fixture.rows[0].name) }));
    await expect(getRouter().push).toHaveBeenCalledWith(`/invoices/${fixture.rows[0].id}`);
    await userEvent.click(canvas.getByRole("button", { name: list.create }));
    await expect(getRouter().push).toHaveBeenCalledWith("/invoices/new");
    await expect(canvas.getAllByText(list.unavailable).length).toBeGreaterThan(0);
  },
};

export const RecoverPendingSave: Story = {
  render: () => <InvoiceDraftListPage identity={identity} canCreate canRecordPayments={false}
    onCreate={fn()} onOpen={recoveredOpen} onReview={fn()} onRecordPayment={fn()} />,
  beforeEach: async () => {
    recoveredOpen.mockClear();
    await savePendingInvoice(pendingSubmission);
    return () => removePendingInvoice(pendingSubmission);
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("button", { name: list.openLabel(fixture.rows[0].name) })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: list.recover }));
    await userEvent.click(await canvas.findByRole("button", { name: recovery.recoveryRetry }));
    await expect(await canvas.findByText(recovery.recoveryCreated(recoveredInvoiceId))).toBeVisible();
    await waitFor(() => expect(recoveredOpen).toHaveBeenCalledWith(recoveredInvoiceId, "draft"));
  },
};

export const PendingIssuance: Story = {
  beforeEach: async () => {
    const record = { userId: identity.userId, input: { workspaceId: identity.workspaceId,
      invoiceId: "00000000-0000-4000-8000-000000000102", submissionId: "00000000-0000-4000-8000-000000000103",
      expectedVersion: 1, reviewHash: "a".repeat(64) } };
    await savePendingIssuance(record);
    return () => removePendingIssuance(record);
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const invoiceId = "00000000-0000-4000-8000-000000000102";
    await userEvent.click(await canvas.findByRole("button", { name: review.recoveryOpen(invoiceId) }));
    await expect(getRouter().push).toHaveBeenCalledWith(`/invoices/${invoiceId}/review`);
  },
};

export const SearchAndFilter: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("button", { name: list.openLabel(fixture.rows[0].name) })).toBeVisible();
    await userEvent.type(canvas.getByRole("searchbox", { name: list.search }), "cabinet");
    await expect(await canvas.findByText(fixture.rows[1].name)).toBeVisible();
    await waitFor(() => expect(canvas.queryByText(fixture.rows[0].name)).not.toBeInTheDocument());
    await expect(requests).toHaveBeenCalledWith(expect.stringContaining("search=cabinet"));
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: list.linkedTo }), "job");
    await expect(await canvas.findByText(list.noResults)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: list.clear }));
    await expect(await canvas.findByText(fixture.rows[0].name)).toBeVisible();
  },
};

export const Empty: Story = {
  beforeEach: () => { empty = true; },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText(list.emptyTitle)).toBeVisible();
  },
};

export const ReadOnlyRecovery: Story = {
  args: { canCreate: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("button", { name: list.openLabel(fixture.rows[0].name) })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: list.create })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: list.recover }));
    await expect(await canvas.findByText(recovery.recoveryNone)).toBeVisible();
    await expect(getRouter().push).not.toHaveBeenCalledWith("/invoices/new");
    await userEvent.click(canvas.getByRole("button", { name: list.openLabel(fixture.rows[0].name) }));
    await expect(getRouter().push).toHaveBeenCalledWith(`/invoices/${fixture.rows[0].id}`);
  },
};

export const EmptyReadOnly: Story = {
  args: { canCreate: false },
  beforeEach: () => { empty = true; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(list.emptyReadOnly)).toBeVisible();
    await expect(canvas.getByRole("button", { name: list.recover })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: list.create })).not.toBeInTheDocument();
  },
};

export const LongNames: Story = {
  beforeEach: () => { longNames = true; },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText("Long".repeat(30))).toBeVisible();
  },
};

export const Retry: Story = {
  beforeEach: () => { status = 500; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent(list.failed);
    status = 200;
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(await canvas.findByText(fixture.rows[0].name)).toBeVisible();
  },
};

export const AccessDenied: Story = {
  beforeEach: () => { status = 404; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent(list.denied);
    await expect(canvas.queryByRole("button", { name: list.recover })).not.toBeInTheDocument();
  },
};

export const InvalidResponse: Story = {
  beforeEach: () => { malformed = true; },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByRole("alert")).toHaveTextContent(list.failed);
  },
};

export const WrongWorkspace: Story = {
  beforeEach: () => { mismatch = true; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent(list.failed);
    await expect(canvas.queryByText(fixture.rows[0].name)).not.toBeInTheDocument();
  },
};

export const LastPageRemoved: Story = {
  beforeEach: () => { shrink = true; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText(fixture.rows[0].name);
    await userEvent.click(canvas.getByRole("button", { name: /Go to page 2/ }));
    await waitFor(() => expect(requests).toHaveBeenCalledWith(expect.stringContaining("page=2")));
    await expect(await canvas.findByText(fixture.rows[0].name)).toBeVisible();
    await waitFor(() => expect(requests.mock.calls.filter(([url]) => String(url).includes("page=1")).length).toBe(2));
  },
};

export const IgnoreLateResponse: Story = {
  beforeEach: () => { holdFirst = true; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(releaseFirst).toBeDefined());
    await userEvent.type(canvas.getByRole("searchbox", { name: list.search }), "cabinet");
    await expect(await canvas.findByText(fixture.rows[1].name)).toBeVisible();
    await expect(firstSignal?.aborted).toBe(true);
    releaseFirst?.();
    await userEvent.click(canvas.getByRole("button", { name: list.openLabel(fixture.rows[1].name) }));
    await expect(canvas.queryByText(fixture.rows[0].name)).not.toBeInTheDocument();
  },
};
