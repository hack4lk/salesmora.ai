import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { InvoiceQuickBooksExport } from './invoice-quickbooks-export';
import { invoiceQuickBooksExportData as copy } from './invoice-quickbooks-export.data';

const sample = copy.stories;
const meta = {
  title: 'Invoices/InvoiceQuickBooksExport',
  component: InvoiceQuickBooksExport,
  args: { workspaceId: sample.workspaceId, invoiceId: sample.invoiceId, invoiceNumber: sample.invoiceNumber, snapshotHash: 'a'.repeat(64) },
  decorators: [Story => <main className="mx-auto max-w-3xl p-4 sm:p-8"><Story /></main>],
  parameters: { layout: 'fullscreen', a11y: { test: 'error' } },
} satisfies Meta<typeof InvoiceQuickBooksExport>;
export default meta;
type Story = StoryObj<typeof meta>;

const mock = (response: Response) => {
  const original = globalThis.fetch;
  globalThis.fetch = (input, init) => String(input).includes('/quickbooks?') ? Promise.resolve(response.clone()) : original(input, init);
  return () => { globalThis.fetch = original; };
};

export const Default: Story = {};

export const DownloadReview: Story = {
  beforeEach: () => mock(Response.json({ generatedBefore: false })),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: copy.export }));
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole('alertdialog'));
    await expect(dialog.getByText(copy.instructions)).toBeVisible();
    await expect(dialog.queryByText(copy.repeat)).not.toBeInTheDocument();
  },
};

export const RepeatReview: Story = {
  beforeEach: () => mock(Response.json({ generatedBefore: true })),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: copy.export }));
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole('alertdialog'));
    await expect(dialog.getByText(copy.repeat)).toBeVisible();
  },
};

export const IneligibleInvoice: Story = {
  beforeEach: () => mock(Response.json({ error: sample.blocked }, { status: 422 })),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: copy.export }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent(sample.blocked);
  },
};
