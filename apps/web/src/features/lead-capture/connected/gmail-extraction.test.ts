import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureSetupViewSchema, type CaptureSetupContext } from '@salesmora/contracts';
import { captureAssistantProposalFixture, captureAssistantWorkspace as workspaceId } from '../../assistant/capture-result/capture-result.fixtures';
import { extractGmailExample } from './gmail-extraction';

const sourceId = '00000000-0000-4000-8000-000000000002';
const messageId = '00000000-0000-4000-8000-000000000003';
const sample = { id: '00000000-0000-4000-8000-000000000004', version: 1, subject: 'Repair', body: 'Name: Jordan' };
const setup: CaptureSetupContext = { sourceId, sourceVersion: 1, draftVersion: 1, name: 'Fictional', configuration: { schemaVersion: 1, type: 'gmail' }, sample, findings: [] };
const ticket = { ...captureAssistantProposalFixture().ticket, operation: 'extract_sample' as const, target: { kind: 'source' as const, sourceId, sourceVersion: 1, draftVersion: 1, approvedVersion: null } };
const review = captureSetupViewSchema.parse({ ticket, review: { name: setup.name, configuration: setup.configuration, before: setup.configuration, base: setup, sample, findings: [] }, receipt: null });
const confirmed = captureSetupViewSchema.parse({ ...review, ticket: { ...ticket, state: 'confirmed' }, receipt: { kind: 'suggestions', sourceId, configuration: setup.configuration, base: setup, sample, findings: [], sampleApproved: false } });
const envelope = { version: 1, runId: messageId, turnId: messageId, messageId };
function stream(events: object[]) {
  const text = events.map((event, index) => `data: ${JSON.stringify({ ...envelope, sequence: index + 1, ...event })}\n\n`).join('');
  return new Response(text, { headers: { 'Content-Type': 'text/event-stream' } });
}
const accepted = { type: 'turn.accepted', threadId: sample.id };
const proposal = { type: 'capture.setup', result: ticket };
const completed = { type: 'turn.completed' };
afterEach(() => vi.unstubAllGlobals());

describe('direct Gmail extraction', () => {
  it('applies only the matching extraction suggestion without approving the sample', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(stream([accepted, proposal, completed]))
      .mockResolvedValueOnce(Response.json({ view: review }))
      .mockResolvedValueOnce(Response.json({ view: confirmed }));
    vi.stubGlobal('fetch', fetch);
    expect(await extractGmailExample(workspaceId, setup, () => true)).toEqual(confirmed);
    const input = JSON.parse(String(fetch.mock.calls[0][1]?.body));
    expect(input.captureSetup).toEqual(setup);
    expect(input.surfaceKey).toBe('lead_capture.setup');
    expect(JSON.parse(String(fetch.mock.calls[2][1]?.body)).decision).toBe('confirm');
  });
  it('does not confirm a result after the setup changes', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(stream([accepted, proposal, completed]))
      .mockResolvedValueOnce(Response.json({ view: review }));
    vi.stubGlobal('fetch', fetch);
    await expect(extractGmailExample(workspaceId, setup, () => false)).rejects.toThrow('changed');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('explains provider budget failures without confirming anything', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(stream([accepted, { type: 'turn.failed', code: 'budget_exceeded' }]));
    vi.stubGlobal('fetch', fetch);
    await expect(extractGmailExample(workspaceId, setup, () => true)).rejects.toThrow('budget');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('does not treat a completed turn without an extraction proposal as success', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(stream([accepted, completed]));
    vi.stubGlobal('fetch', fetch);
    await expect(extractGmailExample(workspaceId, setup, () => true)).rejects.toThrow('No valid extraction review');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
