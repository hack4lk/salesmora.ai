import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { renderLegalChangeEmail } from '@salesmora/data/email/legal-change';

const sample = {
  changeId: '00000000-0000-4000-8000-000000000001',
  termsDocumentId: '00000000-0000-4000-8000-000000000002',
  privacyDocumentId: '00000000-0000-4000-8000-000000000003',
  effectiveAt: new Date('2027-01-15T12:00:00Z'),
  mode: 'normal' as const,
};

function LegalChangeEmailPreview({ mode = 'normal' }: { mode?: 'normal' | 'urgent' }) {
  const email = renderLegalChangeEmail({ ...sample, mode }, 'https://salesmora.ai', '/branding/salesmora-logo.svg');
  return <main className="mx-auto grid w-full max-w-2xl gap-6 p-4 sm:p-8">
    <header><h1 className="m-0 text-heading font-semibold text-ink">Legal change email preview</h1>
      <p className="mb-0 mt-2 text-sm text-muted">Example content only. No email is sent.</p>
      <p className="text-sm"><strong>Subject:</strong> {email.subject}</p></header>
    <iframe title="Legal change email preview" srcDoc={email.html} sandbox="allow-same-origin" className="min-h-screen w-full rounded-xl border border-line bg-canvas" />
  </main>;
}
const meta = { title: 'Email/LegalChange', component: LegalChangeEmailPreview, parameters: { layout: 'fullscreen' } } satisfies Meta<typeof LegalChangeEmailPreview>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Normal: Story = {};
export const Urgent: Story = { args: { mode: 'urgent' } };
export const PlainText: Story = {
  render: () => <main className="mx-auto w-full max-w-2xl p-4"><h1>Legal change plain text preview</h1><pre data-testid="notice-email" className="whitespace-pre-wrap wrap-anywhere">{renderLegalChangeEmail(sample, 'https://salesmora.ai').text}</pre></main>,
  play: async ({ canvasElement }) => {
    const text = within(canvasElement).getByTestId('notice-email');
    await expect(text).toHaveTextContent('timing or status may change');
    await expect(text).toHaveTextContent(`/legal-changes/${sample.changeId}/documents/${sample.termsDocumentId}`);
  },
};
