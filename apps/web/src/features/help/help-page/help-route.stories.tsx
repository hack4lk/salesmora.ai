import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { chatStreamEventSchema } from '@salesmora/contracts';
import { WorkspaceAssistantProvider } from '../../assistant/workspace-assistant/workspace-assistant';
import { HelpRoute } from './help-route';
import { helpVideoModalData } from '../help-video-modal/help-video-modal.data';

const workspaceId = '00000000-0000-4000-8000-000000000081';
const threadId = '00000000-0000-4000-8000-000000000082';
const turnId = '00000000-0000-4000-8000-000000000083';
const messageId = '00000000-0000-4000-8000-000000000084';
const userMessageId = '00000000-0000-4000-8000-000000000085';
const question = 'How do I create a lead?';
const answer = 'Open the create lead form and provide the required information.';
let reply = answer;
const generalKey = `salesmora-chat:${workspaceId}`;
const helpKey = `salesmora-chat:help:storybook-viewer:${workspaceId}`;
const requests = fn();
let holdResponse = false;
let denied = false;
let cancelled = false;
let complete: (() => void) | undefined;
const source = { slug: 'create-lead', title: 'Create a lead', version: 'a'.repeat(64), heading: 'Save a lead', anchor: 'save-a-lead',
  href: `/help/create-lead?workspace=${workspaceId}&version=${'a'.repeat(64)}#save-a-lead` };

const meta = {
  title: 'Help/ConnectedHelpPage',
  component: HelpRoute,
  parameters: { layout: 'fullscreen' },
  args: { workspaceId, chatEnabled: true },
  decorators: [Story => <WorkspaceAssistantProvider enabled initialPageContext={{
    key: 'unrelated-record', label: 'Unrelated lead', recordRefs: [{ type: 'lead', id: turnId }],
  }}><main className="mx-auto max-w-6xl p-4 sm:p-8"><Story /></main></WorkspaceAssistantProvider>],
  beforeEach: () => {
    const original = globalThis.fetch;
    sessionStorage.setItem(generalKey, turnId);
    sessionStorage.removeItem(helpKey);
    requests.mockClear();
    reply = answer;
    holdResponse = false;
    denied = false;
    cancelled = false;
    complete = undefined;
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      requests(url, init?.body);
      if (url.startsWith('/api/chat/threads')) {
        if (new URL(url, 'http://localhost').searchParams.get('mode') !== 'help') throw Error('Help requested general history');
        return Response.json({
          threadId,
          turns: [{ id: turnId, state: cancelled ? 'cancelled' : 'completed', clientTurnId: turnId,
            createdAt: '2026-12-18T12:00:00Z', surfaceKey: 'help', sources: [source] }],
          messages: [
            { id: userMessageId, turnId, role: 'user', text: question },
            { id: messageId, turnId, role: 'assistant', text: reply },
          ],
        });
      }
      if (url === '/api/chat/cancel') {
        cancelled = true;
        complete?.();
        return Response.json({ cancelled: true });
      }
      if (url !== '/api/chat/turns' || init?.method !== 'POST') throw Error('Unexpected mocked Help request');
      if (denied) return Response.json({ error: 'access_denied' }, { status: 403 });
      return new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          let sequence = 0;
          const send = (event: object) => controller.enqueue(new TextEncoder().encode(
            `data: ${JSON.stringify(chatStreamEventSchema.parse({ version: 1, runId: turnId, turnId, sequence: ++sequence, ...event }))}\n\n`,
          ));
          send({ type: 'turn.accepted', threadId, messageId });
          send({ type: 'status', status: 'thinking' });
          send({ type: 'message.delta', messageId, text: reply.slice(0, 10) });
          send({ type: 'message.delta', messageId, text: reply.slice(10) });
          send({ type: 'sources', messageId, sources: [source] });
          complete = () => {
            send({ type: cancelled ? 'turn.cancelled' : 'turn.completed', messageId });
            controller.close();
            complete = undefined;
          };
          if (!holdResponse) complete();
        },
      }), { headers: { 'Content-Type': 'text/event-stream' } });
    };
    return () => {
      complete?.();
      globalThis.fetch = original;
      sessionStorage.removeItem(generalKey);
      sessionStorage.removeItem(helpKey);
    };
  },
} satisfies Meta<typeof HelpRoute>;
export default meta;
type Story = StoryObj<typeof meta>;

async function ask(canvasElement: HTMLElement) {
  const c = within(canvasElement);
  const composer = c.getByRole('textbox', { name: 'Ask the SalesMora assistant' });
  await waitFor(() => expect(composer).toBeEnabled());
  await userEvent.type(composer, question);
  await userEvent.click(c.getByRole('button', { name: 'Ask assistant' }));
  return c;
}

export const AnswerFromHelp: Story = { play: async ({ canvasElement }) => {
  const c = await ask(canvasElement);
  await waitFor(() => expect(c.getByRole('status')).toHaveTextContent('Response complete'));
  await expect(c.getByRole('log')).toHaveTextContent(answer);
  await expect(c.queryByRole('link')).not.toBeInTheDocument();
  const post = requests.mock.calls.find(([url]) => url === '/api/chat/turns');
  if (!post) throw Error('Help did not send a question');
  expect(JSON.parse(String(post[1]))).toEqual({ workspaceId, surfaceKey: 'help', clientTurnId: expect.any(String), message: question });
  expect(sessionStorage.getItem(generalKey)).toBe(turnId);
  expect(sessionStorage.getItem(helpKey)).toBe(threadId);
  expect(requests.mock.calls.some(([url]) => String(url).includes('mode=help'))).toBe(true);
} };

export const FormattedAnswer: Story = {
  beforeEach: () => { reply = 'Choose **Create lead**.\n\n1. Enter a name.\n2. Choose a service.'; },
  play: async ({ canvasElement }) => {
    const c = await ask(canvasElement);
    await waitFor(() => expect(c.getByRole('status')).toHaveTextContent('Response complete'));
    const log = c.getByRole('log');
    await expect(log.querySelector('strong')).toHaveTextContent('Create lead');
    await expect(log.querySelector('ol')).toHaveTextContent('Enter a name.');
    await expect(log).not.toHaveTextContent('**Create lead**');
    await expect(c.queryByRole('link')).not.toBeInTheDocument();
  },
};

export const StopResponse: Story = { play: async ({ canvasElement }) => {
  holdResponse = true;
  const c = await ask(canvasElement);
  await userEvent.click(await c.findByRole('button', { name: 'Stop response' }));
  await waitFor(() => expect(c.getByRole('status')).toHaveTextContent('Response stopped'));
  expect(requests.mock.calls.some(([url]) => url === '/api/chat/cancel')).toBe(true);
} };

export const AccessDenied: Story = { play: async ({ canvasElement }) => {
  denied = true;
  const c = await ask(canvasElement);
  await waitFor(() => expect(c.getByRole('button', { name: 'Ask assistant' })).toBeDisabled());
  await expect(await c.findAllByText('Your access changed. Reload this page before continuing.')).not.toHaveLength(0);
} };

export const SavedHelpConversation: Story = {
  beforeEach: () => { sessionStorage.setItem(helpKey, threadId); },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await waitFor(() => expect(c.getByRole('log')).toHaveTextContent(answer));
    await expect(c.queryByRole('link')).not.toBeInTheDocument();
    expect(requests.mock.calls.every(([url]) => String(url).includes(`thread=${threadId}&mode=help`))).toBe(true);
    expect(sessionStorage.getItem(generalKey)).toBe(turnId);
  },
};

async function checkLeadFormsVideo(canvasElement: HTMLElement) {
  const c = within(canvasElement);
  const card = c.getByRole('button', { name: 'Watch SalesMora - creating lead forms' });
  await expect(card).toBeVisible();
  await expect(card).toHaveTextContent('Learn how to create lead forms in SalesMora.');
  const thumbnail = card.querySelector('img');
  await expect(thumbnail).not.toBeNull();
  await expect(thumbnail).toHaveAttribute('alt', '');
  await waitFor(() => expect(thumbnail?.naturalWidth).toBeGreaterThan(0));
  await expect(thumbnail?.getAttribute('src')).toContain('creating-lead-forms.jpg');
  await userEvent.click(card);
  const page = within(canvasElement.ownerDocument.body);
  const dialog = await page.findByRole('dialog', { name: 'SalesMora - creating lead forms' });
  const player = within(dialog).getByTitle('SalesMora - creating lead forms');
  await expect(player).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/X1YIOH7csvg?rel=0');
  await userEvent.click(within(dialog).getByRole('button', { name: helpVideoModalData.close }));
  await waitFor(() => expect(page.queryByRole('dialog')).not.toBeInTheDocument());
  await expect(card).toHaveFocus();
}

export const LeadFormsVideo: Story = { play: async ({ canvasElement }) => {
  await checkLeadFormsVideo(canvasElement);
} };

export const LeadFormsVideoWithoutChat: Story = { args: { chatEnabled: false }, play: async ({ canvasElement }) => {
  await checkLeadFormsVideo(canvasElement);
} };

export const GmailIntakeVideo: Story = { play: async ({ canvasElement }) => {
  const c = within(canvasElement);
  const card = c.getByRole('button', { name: 'Watch SalesMora - Gmail Capture' });
  await expect(card).toBeVisible();
  const thumbnail = card.querySelector('img');
  await expect(thumbnail).not.toBeNull();
  await expect(thumbnail).toHaveAttribute('alt', '');
  await waitFor(() => expect(thumbnail?.naturalWidth).toBeGreaterThan(0));
  await expect(thumbnail?.getAttribute('src')).toContain('gmail-intake.jpg');
  await userEvent.click(card);
  const page = within(canvasElement.ownerDocument.body);
  const dialog = await page.findByRole('dialog', { name: 'SalesMora - Gmail Capture' });
  await expect(within(dialog).getByTitle('SalesMora - Gmail Capture'))
    .toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/s_VLRodh7eE?rel=0');
  await userEvent.click(within(dialog).getByRole('button', { name: helpVideoModalData.close }));
  await waitFor(() => expect(page.queryByRole('dialog')).not.toBeInTheDocument());
} };
