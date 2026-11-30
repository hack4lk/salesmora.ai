import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { estimateLinkedRecordData as shared } from "../../estimates/estimate-linked-record/estimate-linked-record.data";
import { InvoiceLinkedRecord } from "./invoice-linked-record";
import { invoiceLinkedRecordData as c } from "./invoice-linked-record.data";

const meta = {
  title: "Invoices/InvoiceLinkedRecord",
  component: InvoiceLinkedRecord,
  tags: ["!dev"],
  args: { record: shared.stories.customer },
  decorators: [Story => <main className="mx-auto min-h-screen w-full max-w-2xl bg-canvas p-4 sm:p-8">
    <p className="mb-6 mt-0 text-sm leading-6 text-muted">{c.stories.notice}</p><Story />
  </main>],
} satisfies Meta<typeof InvoiceLinkedRecord>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Customer: Story = {
  tags: ["dev"],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.description)).toBeVisible();
    await expect(canvas.getByText(`${shared.kinds.customer} · ${shared.stories.customer.number}`)).toBeVisible();
    await expect(canvas.getByRole("link", { name: shared.openLabel(shared.open.customer, shared.stories.customer.number) }))
      .toHaveAttribute("href", shared.stories.customer.href);
  },
};

export const Job: Story = {
  args: { record: shared.stories.job },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(shared.stories.job.name)).toBeVisible();
    await expect(canvas.getByText(shared.stories.job.customer.name)).toBeVisible();
  },
};

export const Lead: Story = {
  args: { record: shared.stories.lead },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(shared.stories.lead.name)).toBeVisible();
    await expect(canvas.getByText(shared.stories.lead.customer.name)).toBeVisible();
    await expect(canvas.queryByRole("note")).not.toBeInTheDocument();
  },
};

export const SelectedEstimate: Story = {
  args: { record: shared.stories.job, sourceEstimate: c.stories.source },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(c.source(c.stories.source.number, c.stories.source.revision))).toBeVisible();
    await expect(canvas.getByText(shared.stories.job.customer.name)).toBeVisible();
  },
};

export const NoNavigationPermission: Story = {
  args: { record: { ...shared.stories.job, href: undefined } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("link")).not.toBeInTheDocument();
    await expect(canvas.getByText(shared.cannotOpen)).toBeVisible();
  },
};

export const NoRecord: Story = {
  args: { record: null, sourceEstimate: c.stories.source },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(shared.readOnlyEmpty)).toBeVisible();
    await expect(canvas.queryByRole("button")).not.toBeInTheDocument();
    await expect(canvas.queryByText(c.source(c.stories.source.number, c.stories.source.revision))).not.toBeInTheDocument();
  },
};

export const Pending: Story = {
  args: { disabled: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("link")).not.toBeInTheDocument();
  },
};

export const LeadWithoutCustomer: Story = {
  args: { record: { ...shared.stories.lead, customer: null } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(shared.noCustomer)).toBeVisible();
    await expect(canvas.queryByText(shared.stories.lead.contactName)).not.toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: { state: "loading", sourceEstimate: c.stories.source },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("status")).toHaveTextContent(shared.loading);
    await expect(canvas.queryByText(c.source(c.stories.source.number, c.stories.source.revision))).not.toBeInTheDocument();
    await expect(canvas.queryByText(shared.stories.customer.name)).not.toBeInTheDocument();
  },
};

export const Error: Story = {
  args: { state: "error", onRetry: fn(), sourceEstimate: c.stories.source },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent(shared.loadError);
    await expect(canvas.queryByText(c.source(c.stories.source.number, c.stories.source.revision))).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: shared.retry }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

export const Unavailable: Story = {
  args: { state: "unavailable", sourceEstimate: c.stories.source },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent(shared.unavailable);
    await expect(canvas.queryByText(c.source(c.stories.source.number, c.stories.source.revision))).not.toBeInTheDocument();
    await expect(canvas.queryByText(shared.stories.customer.name)).not.toBeInTheDocument();
    await expect(canvas.queryByRole("link")).not.toBeInTheDocument();
  },
};

export const LongContent: Story = {
  args: {
    record: { ...shared.stories.job, name: shared.stories.longName, customer: { ...shared.stories.job.customer, name: shared.stories.longCustomer } },
    sourceEstimate: c.stories.source,
  },
};
