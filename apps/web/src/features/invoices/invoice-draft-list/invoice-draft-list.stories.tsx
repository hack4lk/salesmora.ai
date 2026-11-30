import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { InvoiceDraftList, type InvoiceDraftListProps, type InvoiceDraftListQuery } from "./invoice-draft-list";
import { invoiceDraftListData as c, invoiceDraftListStoryData as fixture } from "./invoice-draft-list.data";

const initialQuery: InvoiceDraftListQuery = { search: "", parent: "all", page: 1, pageSize: 25 };
function DraftStory(props: Extract<InvoiceDraftListProps, { mode?: "drafts" }>) {
  return <InvoiceDraftList {...props} />;
}
const meta = {
  title: "Invoices/InvoiceDraftList",
  component: DraftStory,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto max-w-7xl bg-canvas p-4 sm:p-8"><Story /></main>],
  args: {
    mode: "drafts",
    result: { state: "ready", rows: fixture.rows, total: fixture.rows.length },
    query: initialQuery, canCreate: true, onQueryChange: fn(), onCreate: fn(), onRecover: fn(), onOpen: fn(),
  },
} satisfies Meta<typeof DraftStory>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Drafts: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.listDescription)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: c.openLabel(fixture.rows[0].name) }));
    await expect(args.onOpen).toHaveBeenCalledWith(fixture.rows[0].id);
    await userEvent.click(canvas.getByRole("button", { name: c.recover }));
    await expect(args.onRecover).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: c.create }));
    await expect(args.onCreate).toHaveBeenCalled();
    await expect(canvas.getAllByText(c.unavailable).length).toBeGreaterThan(0);
  },
};
