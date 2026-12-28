import { StrictMode } from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { EstimateEditorRoute } from './estimate-editor-route';
import { estimateSeedFixture, estimateSharingFixture } from '../../api/api-estimate.fixtures';
import { workflowScope } from '../../api/api-workflow.fixtures';

let writeStatus = 200, sharingStatus = 200;
const writes = fn();
const meta = {
  title: 'Estimates/EstimateEditorRoute', component: EstimateEditorRoute, parameters: { layout: 'fullscreen' },
  decorators: [Story => <StrictMode><main className="p-4 sm:p-8"><Story/></main></StrictMode>],
  args: { workspaceId: workflowScope.workspaceId, currentUserId: workflowScope.viewerId, seed: estimateSeedFixture },
  beforeEach: ({ args }) => {
    writes.mockClear(); writeStatus = 200; sharingStatus = 200;
    let record = structuredClone(args.seed.estimate!);
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input), 'http://localhost'), method = init?.method ?? 'GET';
      if (!url.pathname.startsWith('/api/estimates')) return original(input, init);
      if (method === 'PATCH') {
        const command = JSON.parse(String(init?.body));
        writes(command);
        if (writeStatus !== 200) { writeStatus = 200; return Response.json({ error: 'Fixture save failed. Your edits are retained.' }, { status: 500 }); }
        record = { ...record, values: command.values, version: record.version + 1 };
        return Response.json({ id: record.id, number: record.number, revision: record.revision, version: record.version, updatedAt: record.updatedAt });
      }
      if (url.pathname.endsWith('/sharing')) return Response.json(sharingStatus === 200 ? { ...estimateSharingFixture, estimate: record,
        ...(record.status === 'accepted' ? { draftPaper: null, draft: null, paper: {
          ...estimateSharingFixture.draftPaper!, estimateId: record.id,
          content: { ...estimateSharingFixture.draftPaper!.content, business: { ...estimateSharingFixture.draftPaper!.content.business, logoPath: `/api/estimates/${record.id}/logo` } },
        }, delivery: { email: { state: 'not-sent' }, link: { state: 'active', expiresAt: '2026-11-21T22:00:00Z', firstViewedAt: null } } } : {}),
      } : { error: 'Sharing access withdrawn.' }, { status: sharingStatus });
      if (url.pathname.endsWith('/decision')) return Response.json({
        estimate: { id: record.id, number: record.number, revision: record.revision, version: record.version, name: record.values.details.name,
          recipientName: record.values.details.recipientName, totalCents: 10000, status: record.status, archived: false, decision: null },
        snapshotHash: 'a'.repeat(64), today: estimateSeedFixture.today, timezone: estimateSeedFixture.timezone,
        canDecide: false, canCorrectDecision: false, canConvertToJob: false, convertedJob: null,
      });
      if (url.pathname.endsWith('/lifecycle')) return Response.json({
        estimate: { id: record.id, number: record.number, revision: record.revision, version: record.version,
          name: record.values.details.name, recipientName: record.values.details.recipientName,
          status: record.status, archived: record.archived },
        canVoid: false, events: [], total: 0, nextCursor: null, timezone: estimateSeedFixture.timezone,
      });
      if (url.pathname.endsWith('/revisions')) return Response.json({ number: record.number, currentEstimateId: record.id, version: record.version, snapshotHash: null, canRevise: false, revisions: [], total: 0, nextBeforeRevision: null });
      if (url.pathname.endsWith('/change-orders')) return Response.json({
        canCreate: true, originalTotalCents: 10000, acceptedDeltaCents: 0, agreedTotalCents: 10000, orders: [],
      });
      throw new Error(`Unmocked estimate operation: ${method} ${url.pathname}`);
    };
    return () => { globalThis.fetch = original; };
  },
} satisfies Meta<typeof EstimateEditorRoute>;
export default meta;
type Story = StoryObj<typeof meta>;
export const SavedDraft: Story = { play: async ({ canvasElement }) => {
  await expect(await within(canvasElement).findByRole('textbox', { name: /^Estimate name/ })).toHaveValue('Kitchen remodel estimate');
} };
const squareRevision = '39f9db1a-7cae-4ce4-8e38-d54cf232c8a1';
export const SquareDepositDraft: Story = {
  args: { seed: { ...estimateSeedFixture, squareDepositRevision: squareRevision,
    estimate: { ...estimateSeedFixture.estimate!, values: { ...estimateSeedFixture.estimate!.values,
      paymentLink: 'https://payments.example.test/manual-estimate',
      terms: { ...estimateSeedFixture.estimate!.values.terms, deposit: { type: 'percent', value: '25' } },
    } } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = within(canvas.getByRole('region', { name: 'Payment option' }));
    const square = card.getByRole('radio', { name: /Pay deposit with Square/ });
    await userEvent.click(square);
    await expect(square).toBeChecked();
    await expect(card.queryByRole('textbox', { name: /Payment link/ })).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Save draft' }));
    await expect(await canvas.findByText('Draft saved.')).toBeVisible();
    await expect(writes).toHaveBeenCalledWith(expect.objectContaining({ values: expect.objectContaining({
      squareDepositRevision: squareRevision, paymentLink: 'https://payments.example.test/manual-estimate',
    }) }));
  },
};
export const SaveRetryRetainsDraft: Story = {
  beforeEach: () => { writeStatus = 500; },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    const input = c.getByRole('textbox', { name: /^Estimate name/ });
    await userEvent.clear(input); await userEvent.type(input, 'Revised kitchen estimate');
    await userEvent.click(c.getByRole('button', { name: 'Save draft' }));
    await expect(await c.findByText('Fixture save failed. Your edits are retained.')).toBeVisible();
    await expect(input).toHaveValue('Revised kitchen estimate');
    await expect(writes).toHaveBeenCalledTimes(1);
    await userEvent.click(c.getByRole('button', { name: 'Save draft' }));
    await expect(await c.findByText('Draft saved.')).toBeVisible();
    await expect(writes).toHaveBeenCalledTimes(2);
    await expect(writes.mock.calls[0]).toEqual(writes.mock.calls[1]);
  },
};
export const SharingAccessDenied: Story = {
  beforeEach: () => { sharingStatus = 403; },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('Sharing access withdrawn.')).toBeVisible();
    await expect(writes).not.toHaveBeenCalled();
  },
};
export const AcceptedWithLogo: Story = {
  args: { seed: { ...estimateSeedFixture, estimate: { ...estimateSeedFixture.estimate!, status: 'accepted', version: 2 } } },
  play: async ({ canvasElement, args }) => {
    const card = within(await within(canvasElement).findByRole('region', { name: 'Delivery and customer link' }));
    await expect(await card.findByText('Active', { exact: true })).toBeVisible();
    await expect(card.queryByRole('alert')).not.toBeInTheDocument();
    await expect(writes).not.toHaveBeenCalled();
    await userEvent.click(within(canvasElement).getByRole('button', { name: `Actions for ${args.seed.estimate!.values.details.name}` }));
    await expect(await within(canvasElement.ownerDocument.body).findByRole('menuitem', { name: 'Archive estimate' })).toBeVisible();
  },
};
