import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, within } from 'storybook/test';
import { helpVideoGalleryData } from '../help-video-gallery/help-video-gallery.data';
import { HelpVideoModal } from './help-video-modal';
import { helpVideoModalData as copy } from './help-video-modal.data';

const meta = {
  title: 'Help/HelpVideoModal',
  component: HelpVideoModal,
  args: { video: helpVideoGalleryData.stories[0], onClose: fn() },
} satisfies Meta<typeof HelpVideoModal>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = { play: async ({ canvasElement }) => {
  const page = within(canvasElement.ownerDocument.body);
  const dialog = page.getByRole('dialog', { name: helpVideoGalleryData.stories[0].title });
  await expect(dialog).toBeVisible();
  await expect(within(dialog).getByText(copy.placeholder)).toBeVisible();
  await expect(within(dialog).getByRole('button', { name: copy.close })).toHaveFocus();
} };

export const Closed: Story = { args: { video: null }, play: async ({ canvasElement }) => {
  await expect(within(canvasElement.ownerDocument.body).queryByRole('dialog')).not.toBeInTheDocument();
} };

export const Mobile: Story = { ...Open, globals: { viewport: { value: 'mobile1', isRotated: false } } };
