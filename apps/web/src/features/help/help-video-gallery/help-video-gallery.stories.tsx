import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { HelpVideoModal } from '../help-video-modal/help-video-modal';
import { helpVideoModalData } from '../help-video-modal/help-video-modal.data';
import { HelpVideoGallery, type HelpVideo, type HelpVideoGalleryProps } from './help-video-gallery';
import { helpVideoGalleryData as copy } from './help-video-gallery.data';

function GalleryWithModal(args: HelpVideoGalleryProps) {
  const [selected, setSelected] = useState<HelpVideo | null>(null);
  return <>
    <HelpVideoGallery {...args} onSelect={id => {
      args.onSelect(id);
      setSelected(args.videos.find(video => video.id === id) ?? null);
    }} />
    <HelpVideoModal video={selected} onClose={() => setSelected(null)} />
  </>;
}

const meta = {
  title: 'Help/HelpVideoGallery',
  component: HelpVideoGallery,
  render: args => <GalleryWithModal {...args} />,
  decorators: [Story => <main className="mx-auto max-w-5xl p-4 sm:p-8"><Story /></main>],
  args: { videos: copy.stories, onSelect: fn() },
} satisfies Meta<typeof HelpVideoGallery>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { play: async ({ canvasElement, args }) => {
  const canvas = within(canvasElement);
  await expect(canvas.getByRole('heading', { name: copy.title })).toBeVisible();
  for (const card of canvas.getAllByRole('button')) {
    const thumbnail = card.querySelector('span[aria-hidden="true"]');
    if (!thumbnail) throw Error('Video card is missing its thumbnail');
    await expect(thumbnail).toBeVisible();
    const bounds = thumbnail.getBoundingClientRect();
    await expect(bounds.height).toBeGreaterThan(100);
    await expect(bounds.width / bounds.height).toBeCloseTo(16 / 9, 1);
  }
  const first = canvas.getByRole('button', { name: copy.watch(copy.stories[0].title) });
  await userEvent.click(first);
  await expect(args.onSelect).toHaveBeenLastCalledWith(copy.stories[0].id);
  const page = within(canvasElement.ownerDocument.body);
  const dialog = page.getByRole('dialog', { name: copy.stories[0].title });
  await waitFor(() => expect(dialog).toBeVisible());
  await expect(within(dialog).getByRole('button', { name: helpVideoModalData.close })).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(page.queryByRole('dialog')).not.toBeInTheDocument());
  await expect(first).toHaveFocus();
  const second = canvas.getByRole('button', { name: copy.watch(copy.stories[1].title) });
  second.focus();
  await userEvent.keyboard('{Enter}');
  await expect(args.onSelect).toHaveBeenLastCalledWith(copy.stories[1].id);
  await waitFor(() => expect(page.getByRole('dialog', { name: copy.stories[1].title })).toBeVisible());
  await userEvent.click(page.getByRole('button', { name: helpVideoModalData.close }));
  await waitFor(() => expect(page.queryByRole('dialog')).not.toBeInTheDocument());
  await expect(second).toHaveFocus();
} };

export const Empty: Story = { args: { videos: [] }, play: async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await expect(canvas.getByText(copy.empty)).toBeVisible();
  await expect(canvas.queryByRole('button')).not.toBeInTheDocument();
} };

export const Mobile: Story = { ...Default, globals: { viewport: { value: 'mobile1', isRotated: false } } };
