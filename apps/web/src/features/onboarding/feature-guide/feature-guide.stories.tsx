import { useState } from 'react';
import Image from 'next/image';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { FeatureGuide, type FeatureGuideProps } from './feature-guide';
import { featureGuideData as copy } from './feature-guide.data';
import { featureGuideSlides } from './feature-guide-slides';
import { useWorkspaceFeatureGuide, WorkspaceFeatureGuideProvider } from './workspace-feature-guide';

const ownerSlides = featureGuideSlides('owner');
const fieldSlides = featureGuideSlides('field');

function WorkspacePreview({ open: initialOpen, slides, onClose }: FeatureGuideProps) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <main className="min-h-screen bg-canvas">
      <header className="flex items-center justify-between gap-3 border-b border-line bg-paper p-4 sm:px-8">
        <Image src="/branding/salesmora-logo.svg" alt="SalesMora.ai" width={112} height={26} className="h-auto w-28" />
        <button type="button" className="rounded-lg border border-line bg-paper p-2 font-semibold text-primary"
          onClick={() => setOpen(true)}>{copy.title}</button>
      </header>
      <section className="mx-auto max-w-6xl p-4 sm:p-8">
        <p className="text-sm font-semibold text-muted">Northstar Plumbing</p>
        <h1 className="text-3xl font-bold text-ink">Welcome, Sam</h1>
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {['New inquiries', 'Follow-ups', 'Upcoming visits'].map(label =>
            <p key={label} className="rounded-xl border border-line bg-paper p-4 font-semibold text-ink">{label}</p>)}
        </div>
      </section>
      <FeatureGuide open={open} slides={slides} onClose={outcome => {
        setOpen(false);
        onClose(outcome);
      }} />
    </main>
  );
}

const meta = {
  title: 'Onboarding/Feature Guide',
  component: FeatureGuide,
  parameters: { layout: 'fullscreen' },
  args: { open: true, slides: ownerSlides, onClose: fn() },
  render: args => <WorkspacePreview {...args} />,
} satisfies Meta<typeof FeatureGuide>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Owner: Story = {};
export const Admin: Story = { args: { slides: featureGuideSlides('admin') } };
export const Office: Story = { args: { slides: featureGuideSlides('office') } };
export const Field: Story = { args: { slides: fieldSlides } };

export const NavigateAndDismiss: Story = {
  args: { slides: fieldSlides, onClose: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    const dialog = await canvas.findByRole('dialog', { name: copy.title });
    const guide = within(dialog);
    await expect(guide.getByRole('button', { name: copy.back })).toBeDisabled();
    await expect(guide.getByRole('status')).toHaveTextContent('Slide 1 of 7');
    await userEvent.click(guide.getByRole('button', { name: copy.next }));
    await expect(guide.getByRole('heading', { name: 'Leads' })).toHaveFocus();
    await userEvent.click(guide.getByRole('button', { name: copy.back }));
    await expect(guide.getByRole('heading', { name: 'Home' })).toBeVisible();
    await userEvent.click(guide.getByRole('button', { name: copy.close }));
    await expect(args.onClose).toHaveBeenCalledWith('dismissed');
    await expect(canvas.queryByRole('dialog')).not.toBeInTheDocument();
    const replay = canvas.getByRole('button', { name: copy.title });
    await userEvent.click(replay);
    await userEvent.click(canvas.getByRole('button', { name: copy.dismiss }));
    await expect(replay).toHaveFocus();
  },
};

export const CompleteAndReplay: Story = {
  args: { slides: [ownerSlides[0]], onClose: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    const finish = await canvas.findByRole('button', { name: copy.finish });
    await userEvent.click(finish);
    await expect(args.onClose).toHaveBeenCalledWith('finished');
    await expect(canvas.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: copy.title }));
    await expect(canvas.getByRole('status')).toHaveTextContent('Slide 1 of 1');
  },
};

const connectedViewer = 'feature-guide-story-viewer';
const saveSeen = fn();

function ConnectedPreview() {
  const guide = useWorkspaceFeatureGuide('field', { pages: ['home', 'jobs'], billing: false, permissions: false }, false);
  return (
    <main className="min-h-screen bg-canvas p-8">
      <h1 className="text-xl font-semibold text-ink">Northstar Plumbing</h1>
      <button type="button" onClick={guide.replay}>{copy.title}</button>
      <FeatureGuide slides={guide.slides} open={guide.open} onClose={guide.close} />
    </main>
  );
}

export const WorkspaceIntegration: Story = {
  render: () => (
    <WorkspaceFeatureGuideProvider viewerId={connectedViewer} autoOpen>
      <ConnectedPreview />
    </WorkspaceFeatureGuideProvider>
  ),
  beforeEach: () => {
    saveSeen.mockClear();
    const original = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      if (input !== '/api/account/feature-guide') return original(input, init);
      if (init?.method === 'PUT') {
        saveSeen(JSON.parse(String(init.body)));
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.resolve(Response.json({ viewerId: connectedViewer, seen: false }));
    };
    return () => { globalThis.fetch = original; };
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    const dialog = within(await canvas.findByRole('dialog', { name: copy.title }));
    await expect(dialog.getByRole('status')).toHaveTextContent('Slide 1 of 2');
    await userEvent.click(dialog.getByRole('button', { name: copy.next }));
    await expect(dialog.getByRole('heading', { name: 'Jobs' })).toHaveFocus();
    await userEvent.click(dialog.getByRole('button', { name: copy.finish }));
    await waitFor(() => expect(saveSeen).toHaveBeenCalledWith({ viewerId: connectedViewer }));
    await userEvent.click(canvas.getByRole('button', { name: copy.title }));
    await expect(canvas.getByRole('heading', { name: 'Home' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: copy.dismiss }));
    await expect(saveSeen).toHaveBeenCalledTimes(1);
  },
};
