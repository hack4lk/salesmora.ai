import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { InvoiceList, type InvoiceDraftListProps, type InvoiceListRow } from "./invoice-draft-list";
import { invoiceDraftListData as draft, invoiceListData as c, invoiceListStoryData as fixture } from "./invoice-draft-list.data";

type Props = Extract<InvoiceDraftListProps, { mode: "invoices" }>;
const rows: readonly InvoiceListRow[] = fixture.rows;

function ListStory(props: Props) {
  const [view, setView] = useState(props.view);
  const [query, setQuery] = useState(props.query);
  const search = query.search.trim().toLowerCase();
  const matching = props.result.state === "ready" ? props.result.rows.filter(row => {
    const inView = view === "all" || (view === "drafts" && row.status === "draft")
      || (view === "sent" && row.delivery === "sent")
      || (view === "unpaid" && (row.status === "unpaid" || row.status === "overdue"))
      || (view === "paid" && row.status === "paid");
    const matchesSearch = `${row.name} ${row.customerName ?? ""} ${row.number ?? ""}`.toLowerCase().includes(search);
    return inView && matchesSearch && (query.parent === "all" || row.parent?.type === query.parent);
  }) : [];
  const result = props.result.state === "ready"
    ? { state: "ready" as const, rows: matching.slice((query.page - 1) * query.pageSize, query.page * query.pageSize), total: matching.length }
    : props.result;
  return <InvoiceList {...props} result={result} view={view} query={query}
    onViewChange={(next: Props["view"]) => { setView(next); setQuery(current => ({ ...current, page: 1 })); props.onViewChange(next); }}
    onQueryChange={next => { setQuery(next); props.onQueryChange(next); }} />;
}

const meta = {
  title: "Invoices/InvoiceList",
  component: ListStory,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto max-w-7xl bg-canvas p-4 sm:p-8">
    <p className="m-0 mb-4 text-sm text-muted">{fixture.notice}</p><Story />
  </main>],
  args: {
    mode: "invoices", view: "all", result: { state: "ready", rows, total: rows.length },
    query: { search: "", parent: "all", page: 1, pageSize: 25 }, canCreate: true,
    canRecordPayments: true, onRecordPayment: fn(), onViewChange: fn(), onQueryChange: fn(),
    onCreate: fn(), onRecover: fn(), onOpen: fn(),
  },
} satisfies Meta<typeof ListStory>;
export default meta;
type Story = StoryObj<typeof meta>;

export const All: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.resultCount(6))).toBeVisible();
    await expect(canvas.getAllByText(c.statuses.noPaymentRequired).some(element => element.getClientRects().length > 0)).toBe(true);
    await userEvent.click(canvas.getByRole("button", { name: draft.openLabel(rows[0].name) }));
    await expect(args.onOpen).toHaveBeenCalledWith(rows[0].id, "draft");
    await userEvent.click(canvas.getByRole("button", { name: draft.openLabel(rows[1].name) }));
    await expect(args.onOpen).toHaveBeenCalledWith(rows[1].id, "issued");
    await userEvent.click(canvas.getByRole("button", { name: draft.create }));
    await userEvent.click(canvas.getByRole("button", { name: draft.recover }));
    await expect(args.onCreate).toHaveBeenCalledOnce();
    await expect(args.onRecover).toHaveBeenCalledOnce();
  },
};

export const Drafts: Story = {
  args: { view: "drafts" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.resultCount(1))).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[0].name) })).toBeVisible();
  },
};
export const Sent: Story = {
  args: { view: "sent" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.resultCount(3))).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[1].name) })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: draft.openLabel(rows[3].name) })).not.toBeInTheDocument();
  },
};
export const Unpaid: Story = {
  args: { view: "unpaid" },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.resultCount(3))).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[2].name) })).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[3].name) })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: draft.openLabel(rows[5].name) })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: c.recordPaymentLabel(rows[2].name) }));
    await expect(args.onRecordPayment).toHaveBeenCalledWith(rows[2].id);
  },
};
export const CustomerResponseIsSeparateFromPayment: Story = {
  args: { view: "unpaid" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const label of ["Accepted", "Declined", "Awaiting response"]) {
      await expect(canvas.getAllByText(label).some(element => element.getClientRects().length > 0)).toBe(true);
    }
    await expect(canvas.getByRole("button", { name: c.recordPaymentLabel(rows[2].name) })).toBeVisible();
  },
};
export const PaymentActionOnlyOnUnpaidView: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const view of ["all", "drafts", "sent", "paid"] as const) {
      await userEvent.click(canvas.getByRole("tab", { name: c.tabs[view] }));
      await expect(canvas.queryByRole("button", { name: c.recordPaymentLabel(rows[1].name) })).not.toBeInTheDocument();
    }
    await userEvent.click(canvas.getByRole("tab", { name: c.tabs.unpaid }));
    await expect(canvas.getByRole("button", { name: c.recordPaymentLabel(rows[1].name) })).toBeVisible();
    await expect(canvas.getByRole("button", { name: c.recordPaymentLabel(rows[2].name) })).toBeVisible();
  },
};
export const PaymentActionPermissionDenied: Story = {
  args: { canRecordPayments: false, view: "unpaid" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("button", { name: c.recordPaymentLabel(rows[1].name) })).not.toBeInTheDocument();
  },
};
export const Paid: Story = {
  args: { view: "paid" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.resultCount(1))).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[4].name) })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: draft.openLabel(rows[5].name) })).not.toBeInTheDocument();
  },
};

export const TabsAndKeyboard: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const all = canvas.getByRole("tab", { name: c.tabs.all });
    all.focus();
    await userEvent.keyboard("{ArrowRight}");
    const drafts = canvas.getByRole("tab", { name: c.tabs.drafts });
    await expect(drafts).toHaveFocus();
    await expect(drafts).toHaveAttribute("aria-selected", "true");
    await expect(canvas.getByText(c.resultCount(1))).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[0].name) })).toBeVisible();
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByText(c.resultCount(3))).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[1].name) })).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[2].name) })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: draft.openLabel(rows[3].name) })).not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByText(c.resultCount(3))).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[1].name) })).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[2].name) })).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[3].name) })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: draft.openLabel(rows[5].name) })).not.toBeInTheDocument();
    await userEvent.keyboard("{End}");
    await expect(canvas.getByRole("tab", { name: c.tabs.paid })).toHaveFocus();
    await expect(canvas.getByText(c.resultCount(1))).toBeVisible();
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[4].name) })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: draft.openLabel(rows[5].name) })).not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowRight}");
    await expect(all).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    await expect(canvas.getByRole("tab", { name: c.tabs.paid })).toHaveFocus();
    await userEvent.keyboard("{End}{Home}");
    await expect(all).toHaveFocus();
    await expect(args.onViewChange).toHaveBeenCalledWith("unpaid");
  },
};

export const SearchAndFilter: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const search = canvas.getByRole("searchbox", { name: c.search });
    await userEvent.type(search, "INV-0002");
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[2].name) })).toBeVisible();
    await userEvent.selectOptions(canvas.getByLabelText(draft.linkedTo), "job");
    await expect(canvas.getByText(c.noResults)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: c.clear }));
    await expect(search).toHaveValue("");
    await expect(canvas.getByText(c.resultCount(6))).toBeVisible();
    await expect(args.onQueryChange).toHaveBeenLastCalledWith({ search: "", parent: "all", page: 1, pageSize: 25 });
  },
};

export const Empty: Story = {
  args: { result: { state: "ready", rows: [], total: 0 } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("heading", { name: c.emptyTitle })).toBeVisible();
  },
};
export const EmptyView: Story = {
  args: { view: "paid", result: { state: "ready", rows: [rows[0]], total: 1 } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.noResults)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: c.clear })).not.toBeInTheDocument();
  },
};
export const Paginated: Story = {
  args: { query: { search: "", parent: "all", page: 2, pageSize: 2 } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[2].name) })).toBeVisible();
    await userEvent.type(canvas.getByRole("searchbox", { name: c.search }), "Garden");
    await expect(canvas.getByRole("button", { name: draft.openLabel(rows[4].name) })).toBeVisible();
    await expect(args.onQueryChange).toHaveBeenLastCalledWith({ search: "Garden", parent: "all", page: 1, pageSize: 2 });
  },
};
export const EmptyReadOnly: Story = {
  args: { result: { state: "ready", rows: [], total: 0 }, canCreate: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.emptyReadOnly)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: draft.create })).not.toBeInTheDocument();
  },
};
export const ReadOnly: Story = {
  args: { canCreate: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("button", { name: draft.create })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: draft.openLabel(rows[1].name) }));
    await expect(args.onOpen).toHaveBeenCalledWith(rows[1].id, "issued");
  },
};
export const Loading: Story = { args: { result: { state: "loading" } } };
export const Error: Story = {
  args: { result: { state: "error", onRetry: fn() } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent(c.failed);
    await userEvent.click(canvas.getByRole("button", { name: /try again/i }));
    if (args.result.state === "error") await expect(args.result.onRetry).toHaveBeenCalledOnce();
  },
};
export const Denied: Story = {
  args: { result: { state: "denied" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(draft.denied)).toBeVisible();
    await expect(canvas.queryByRole("tablist")).not.toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: draft.create })).not.toBeInTheDocument();
  },
};
