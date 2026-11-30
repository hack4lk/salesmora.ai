import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { getRouter } from "@storybook/nextjs-vite/navigation.mock";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { invoiceListQuerySchema, type InvoiceListRow } from "@salesmora/contracts";
import { InvoiceAppRoute } from "../invoice-app-route/invoice-app-route";
import { invoiceDraftListData as draft } from "../invoice-draft-list/invoice-draft-list.data";
import type { InvoiceListView } from "../invoice-draft-list/invoice-draft-list";
import { invoiceListData as list, invoiceListStoryData as fixture } from "../invoice-draft-list/invoice-draft-list.data";

const identity = { userId: "invoice-list-page-story-user", workspaceId: "00000000-0000-4000-8000-000000000101" };
const rows: readonly InvoiceListRow[] = fixture.rows;
const requests = fn();
let responseStatus = 200;
let empty = false;
let emptyPaid = false;
let malformed = false;
let mismatch = false;

function inView(row: InvoiceListRow, view: InvoiceListView) {
  if (view === "all") return true;
  if (view === "drafts") return row.status === "draft";
  if (view === "sent") return row.status !== "draft" && row.delivery === "sent";
  if (view === "unpaid") return row.status === "unpaid" || row.status === "overdue";
  return row.status === "paid";
}

const meta = {
  title: "Invoices/InvoiceListPage",
  component: InvoiceAppRoute,
  parameters: { layout: "fullscreen", nextjs: { appDirectory: true, navigation: { pathname: "/invoices" } } },
  decorators: [Story => <main className="mx-auto max-w-7xl bg-canvas p-4 sm:p-8">
    <p className="m-0 mb-4 text-sm text-muted">{fixture.notice}</p><Story />
  </main>],
  args: {
    identity, canCreate: true, canConvert: false, mode: "list", invoiceListMode: "invoices",
    canRecordPayments: true, allowedKinds: ["customer", "job", "lead"],
  },
  beforeEach: () => {
    requests.mockClear();
    responseStatus = 200;
    empty = false;
    emptyPaid = false;
    malformed = false;
    mismatch = false;
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname !== "/api/invoices" || init?.method !== "GET") return original(input, init);
      requests(String(input));
      if (responseStatus !== 200) return Response.json({ error: "Invoice list unavailable." }, { status: responseStatus });
      if (malformed) return Response.json({ rows: "invalid" });
      const query = invoiceListQuerySchema.parse({
        workspaceId: mismatch ? "00000000-0000-4000-8000-000000000999" : url.searchParams.get("workspace"),
        search: url.searchParams.get("search"),
        parent: url.searchParams.get("parent"),
        page: Number(url.searchParams.get("page")),
        pageSize: Number(url.searchParams.get("pageSize")),
        view: url.searchParams.get("view"),
      });
      const search = query.search.trim().toLowerCase();
      const matching = (empty || (emptyPaid && query.view === "paid") ? [] : rows).filter(row => inView(row, query.view)
        && `${row.name} ${row.customerName ?? ""} ${row.number ?? ""}`.toLowerCase().includes(search)
        && (query.parent === "all" || row.parent?.type === query.parent));
      const start = (query.page - 1) * query.pageSize;
      return Response.json({ query, rows: matching.slice(start, start + query.pageSize), total: matching.length });
    };
    return () => { globalThis.fetch = original; };
  },
} satisfies Meta<typeof InvoiceAppRoute>;
export default meta;
type Story = StoryObj<typeof meta>;

export const AllAndOpen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(list.resultCount(rows.length))).toBeVisible();
    await expect(requests).toHaveBeenCalledWith(expect.stringContaining("view=all"));
    await userEvent.click(canvas.getByRole("button", { name: draft.openLabel(rows[0].name) }));
    await expect(getRouter().push).toHaveBeenCalledWith(`/invoices/${rows[0].id}`);
    await userEvent.click(canvas.getByRole("button", { name: draft.openLabel(rows[1].name) }));
    await expect(getRouter().push).toHaveBeenCalledWith(`/invoices/${rows[1].id}/review`);
  },
} satisfies Story;

export const SentAndUnpaid: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("button", { name: draft.openLabel(rows[0].name) });
    await userEvent.click(canvas.getByRole("tab", { name: list.tabs.sent }));
    await expect(await canvas.findByText(list.resultCount(3))).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[1].name) })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: draft.openLabel(rows[3].name) })).not.toBeInTheDocument();
    await waitFor(() => expect(requests).toHaveBeenCalledWith(expect.stringContaining("view=sent")));
    await userEvent.click(canvas.getByRole("tab", { name: list.tabs.unpaid }));
    await expect(await canvas.findByText(list.resultCount(3))).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[2].name) })).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[3].name) })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: list.recordPaymentLabel(rows[2].name) }));
    await expect(getRouter().push).toHaveBeenCalledWith(`/invoices/${rows[2].id}/payment`);
    await expect(canvas.queryByRole("button", { name: draft.openLabel(rows[5].name) })).not.toBeInTheDocument();
    await waitFor(() => expect(requests).toHaveBeenCalledWith(expect.stringContaining("view=unpaid")));
  },
};

export const SearchAndFilter: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("button", { name: draft.openLabel(rows[0].name) });
    await userEvent.click(canvas.getByRole("tab", { name: list.tabs.unpaid }));
    await waitFor(() => expect(canvas.getByRole("button", { name: draft.openLabel(rows[2].name) })).toBeVisible(), { timeout: 5000 });
    await userEvent.type(canvas.getByRole("searchbox", { name: list.search }), "INV-0002");
    await waitFor(() => expect(canvas.getByRole("button", { name: draft.openLabel(rows[2].name) })).toBeVisible(), { timeout: 5000 });
    await waitFor(() => expect(requests).toHaveBeenCalledWith(expect.stringContaining("view=unpaid")));
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: draft.linkedTo }), "job");
    await expect(await canvas.findByText(list.noResults)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: list.clear }));
    await waitFor(() => expect(canvas.getByRole("button", { name: draft.openLabel(rows[2].name) })).toBeVisible(), { timeout: 5000 });
  },
};

export const Empty: Story = {
  beforeEach: () => { empty = true; },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText(list.emptyTitle)).toBeVisible();
  },
};

export const EmptyView: Story = {
  beforeEach: () => { emptyPaid = true; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("button", { name: draft.openLabel(rows[0].name) });
    await userEvent.click(canvas.getByRole("tab", { name: list.tabs.paid }));
    await expect(await canvas.findByText(list.noResults)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: list.clear })).not.toBeInTheDocument();
  },
};

export const ReadOnly: Story = {
  args: { canCreate: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("button", { name: draft.openLabel(rows[0].name) });
    await expect(canvas.queryByRole("button", { name: draft.create })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: draft.openLabel(rows[1].name) }));
    await expect(getRouter().push).toHaveBeenCalledWith(`/invoices/${rows[1].id}/review`);
    await expect(args.canCreate).toBe(false);
  },
};

export const PaymentPermissionDenied: Story = {
  args: { canRecordPayments: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("button", { name: draft.openLabel(rows[0].name) });
    await userEvent.click(canvas.getByRole("tab", { name: list.tabs.unpaid }));
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[2].name) })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: list.recordPaymentLabel(rows[2].name) }))
      .not.toBeInTheDocument();
  },
};

export const Retry: Story = {
  beforeEach: () => { responseStatus = 500; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent(list.failed);
    responseStatus = 200;
    await userEvent.click(canvas.getByRole("button", { name: /try again/i }));
    await expect(await canvas.findByRole("button", { name: draft.openLabel(rows[0].name) })).toBeVisible();
  },
};

export const AccessDenied: Story = {
  beforeEach: () => { responseStatus = 403; },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent(draft.denied);
    await expect(canvas.queryByRole("tablist")).not.toBeInTheDocument();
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
