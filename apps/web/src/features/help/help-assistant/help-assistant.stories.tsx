import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { AssistantMessage } from '@salesmora/ui';
import { HelpAssistant, type HelpAssistantProps } from './help-assistant';
import { helpAssistantData as copy } from './help-assistant.data';

function Conversation(args: HelpAssistantProps) {
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  return <HelpAssistant {...args} messages={messages} onSend={async text => {
    const result = await args.onSend(text);
    if (result.ok) setMessages(previous => [...previous,
      { id: `${previous.length}-user`, role: 'user', text },
      { id: `${previous.length}-assistant`, role: 'assistant', text: copy.stories.answer },
    ]);
    return result;
  }} />;
}

const meta = {
  title: 'Help/HelpAssistant',
  component: HelpAssistant,
  decorators: [Story => <main className="mx-auto max-w-5xl p-4 sm:p-8"><Story /></main>],
  args: { onSend: fn<HelpAssistantProps['onSend']>(async () => ({ ok: true })) },
} satisfies Meta<typeof HelpAssistant>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = { play: async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await expect(canvas.getByRole('region', { name: copy.title })).toBeVisible();
  await expect(canvas.getByText('Get quick answers, step-by-step help, and tips — all in one place.')).toBeVisible();
  await expect(canvas.getByText(copy.emptyConversation)).toBeVisible();
  await expect(canvas.getByRole('textbox', { name: 'Ask the SalesMora assistant' })).toBeVisible();
  await expect(canvas.queryByRole('dialog')).not.toBeInTheDocument();
} };

export const NewConversation: Story = {
  args: { onNewConversation: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'New conversation' }));
    await expect(args.onNewConversation).toHaveBeenCalledOnce();
  },
};

export const ConversationWithAnswer: Story = {
  render: args => <Conversation {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const composer = canvas.getByRole('textbox', { name: 'Ask the SalesMora assistant' });
    await userEvent.type(composer, copy.stories.question);
    await userEvent.click(canvas.getByRole('button', { name: 'Ask assistant' }));
    await expect(args.onSend).toHaveBeenCalledWith(copy.stories.question);
    await expect(canvas.getByRole('log')).toHaveTextContent(copy.stories.answer);
    await expect(composer).toHaveValue('');
    await expect(composer).toHaveFocus();
  },
};

const messageWithSource: AssistantMessage = {
  id: 'answer', role: 'assistant', text: copy.stories.answer,
  sources: [{ slug: 'example', anchor: 'example', title: 'Example guide', heading: 'Example', href: '/help/example' }],
};
export const NoSourceLinks: Story = { args: { messages: [messageWithSource] }, play: async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await expect(canvas.getByText(copy.stories.answer)).toBeVisible();
  await expect(canvas.queryByRole('link')).not.toBeInTheDocument();
} };

export const FormattedAnswer: Story = {
  args: { messages: [
    { id: 'question', role: 'user', text: 'What does **Create lead** do?' },
    { id: 'formatted', role: 'assistant', text: '### Create a lead\n\nChoose **Create lead** and enter *required details*.\n\n1. Enter a name.\n2. Choose a service.\n\n- Review the draft.\n- Confirm when ready.\n\nUse `Save draft` to keep your work.\n\n```text\nA long draft value that should remain readable on mobile screens without widening the Help page.\n```\n\n[Guide](https://example.com)\n\n![Preview](https://example.com/preview.png)\n\n<img src=\"invalid\" onerror=\"alert(1)\">\n\n<script>alert(1)</script>' },
  ] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const log = canvas.getByRole('log');
    await expect(canvas.getByText('What does **Create lead** do?')).toBeVisible();
    await expect(within(log).getByRole('heading', { name: 'Create a lead', level: 3 })).toBeVisible();
    await expect(log.querySelector('strong')).toHaveTextContent('Create lead');
    await expect(log.querySelector('em')).toHaveTextContent('required details');
    await expect(log.querySelector('ol')).toHaveTextContent('Enter a name.');
    await expect(log.querySelector('ul')).toHaveTextContent('Review the draft.');
    await expect(log.querySelector('code')).toHaveTextContent('Save draft');
    await expect(log.querySelector('pre code')).toHaveTextContent('A long draft value');
    await expect(log).not.toHaveTextContent('Choose **Create lead**');
    await expect(log.querySelector('a, img, script')).toBeNull();
    await expect(log).not.toHaveTextContent('alert(1)');
  },
};

export const Thinking: Story = { args: { runStatus: 'thinking' }, play: async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await expect(canvas.getByRole('status')).toHaveTextContent('Thinking');
  await expect(canvas.getByRole('textbox', { name: 'Ask the SalesMora assistant' })).toBeDisabled();
} };

export const NoAnswer: Story = { args: { messages: [{ id: 'no-answer', role: 'assistant', text: copy.stories.noAnswer }] } };

export const ErrorAndRetry: Story = { play: async ({ canvasElement, args }) => {
  args.onSend.mockResolvedValueOnce({ ok: false, message: copy.stories.error });
  const canvas = within(canvasElement);
  const composer = canvas.getByRole('textbox', { name: 'Ask the SalesMora assistant' });
  await userEvent.type(composer, copy.stories.question);
  await userEvent.click(canvas.getByRole('button', { name: 'Ask assistant' }));
  await expect(canvas.getByRole('alert')).toHaveTextContent(copy.stories.error);
  await expect(composer).toHaveValue(copy.stories.question);
  await userEvent.click(canvas.getByRole('button', { name: 'Ask assistant' }));
  await expect(args.onSend).toHaveBeenCalledTimes(2);
  await expect(canvas.queryByRole('alert')).not.toBeInTheDocument();
} };

export const Mobile: Story = { ...Empty, globals: { viewport: { value: 'mobile1', isRotated: false } } };
