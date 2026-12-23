import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { AssistantMessage } from '@salesmora/ui';
import { helpAssistantData } from '../help-assistant/help-assistant.data';
import { helpVideoGalleryData } from '../help-video-gallery/help-video-gallery.data';
import { helpVideoModalData } from '../help-video-modal/help-video-modal.data';
import { HelpPage, type HelpPageProps } from './help-page';
import { helpPageData as copy } from './help-page.data';

function HelpPagePreview(args: HelpPageProps) {
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  return <HelpPage {...args} assistant={{
    ...args.assistant,
    messages,
    onSend: async text => {
      const result = await args.assistant.onSend(text);
      if (result.ok) setMessages(previous => [...previous,
        { id: `${previous.length}-user`, role: 'user', text },
        { id: `${previous.length}-assistant`, role: 'assistant', text: helpAssistantData.stories.answer },
      ]);
      return result;
    },
  }} />;
}

const meta = {
  title: 'Help/HelpPage',
  component: HelpPage,
  parameters: { layout: 'fullscreen' },
  decorators: [Story => <main className="mx-auto max-w-6xl p-4 sm:p-8"><Story /></main>],
  render: args => <HelpPagePreview {...args} />,
  args: {
    assistant: { onSend: fn<HelpPageProps['assistant']['onSend']>(async () => ({ ok: true })) },
    videos: helpVideoGalleryData.stories,
  },
} satisfies Meta<typeof HelpPage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { play: async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await expect(canvas.getByRole('heading', { level: 1, name: copy.title })).toBeVisible();
  const composer = canvas.getByRole('textbox', { name: 'Ask the SalesMora assistant' });
  await userEvent.type(composer, helpAssistantData.stories.question);
  await userEvent.click(canvas.getByRole('button', { name: 'Ask assistant' }));
  await expect(canvas.getByRole('log')).toHaveTextContent(helpAssistantData.stories.answer);
  await expect(canvas.queryByRole('link')).not.toBeInTheDocument();

  const card = canvas.getByRole('button', { name: helpVideoGalleryData.watch(helpVideoGalleryData.stories[0].title) });
  await userEvent.click(card);
  const page = within(canvasElement.ownerDocument.body);
  await waitFor(() => expect(page.getByRole('dialog', { name: helpVideoGalleryData.stories[0].title })).toBeVisible());
  await userEvent.click(page.getByRole('button', { name: helpVideoModalData.close }));
  await waitFor(() => expect(page.queryByRole('dialog')).not.toBeInTheDocument());
  await expect(card).toHaveFocus();
  await expect(canvas.getByRole('log')).toHaveTextContent(helpAssistantData.stories.answer);
} };

export const NoVideos: Story = { args: { videos: [] }, play: async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await expect(canvas.getByText(helpVideoGalleryData.empty)).toBeVisible();
  await expect(canvas.getByRole('textbox', { name: 'Ask the SalesMora assistant' })).toBeEnabled();
} };

export const Mobile: Story = { ...Default, globals: { viewport: { value: 'mobile1', isRotated: false } } };
