import { captureSetupCanonical, captureSetupViewSchema, type CaptureAssistantProposalTicket, type CaptureSetupContext } from '@salesmora/contracts';
import { readChatStream } from '../../assistant/chat-stream';
import { captureProposalResponse } from '../../assistant/capture-result/capture-result.requests';
import { GmailExtractionError } from '../gmail-email-example/gmail-email-example.validation';

const prompt = 'Extract and map the current email example. Prepare an extraction review with exact supporting quotes; do not connect Gmail.';
const stale = 'The capture setup changed during extraction. Reload or review your changes, then try again.';
const interrupted = 'Extraction was interrupted before a complete result was returned. Your example is preserved; try again.';
const failureMessages = {
  access_denied: 'You do not have permission to extract fields for this workspace. Check your access and try again.',
  rate_limited: 'Extraction is temporarily rate limited. Wait a moment and try again.',
  provider_unavailable: 'The extraction provider is unavailable. Try again later or check the AI configuration.',
  timeout: 'Extraction timed out before it finished. Try again with a shorter example.',
  interrupted,
  budget_exceeded: 'The workspace AI budget has been reached. Ask an administrator to review the budget before retrying.',
} as const;

function requestFailure(status: number) {
  if ([401, 403, 404, 423].includes(status)) return failureMessages.access_denied;
  if (status === 409) return stale;
  if (status === 413) return 'The example and setup are too large to process together. Shorten the example and try again.';
  if (status === 429) return failureMessages.rate_limited;
  return failureMessages.provider_unavailable;
}

async function request(url: string, init?: RequestInit) {
  let response: Response;
  try { response = await fetch(url, { ...init, cache: 'no-store' }); }
  catch { throw new GmailExtractionError('The extraction service could not be reached. Check your connection and try again.'); }
  if (!response.ok) throw new GmailExtractionError(requestFailure(response.status));
  return response;
}
async function readProposal(response: Response, ticket: CaptureAssistantProposalTicket, decision?: 'confirm') {
  try { return captureProposalResponse(ticket, raw => captureSetupViewSchema.parse(raw), await response.json(), decision); }
  catch (error) {
    console.error('Gmail extraction returned an invalid proposal response.', error instanceof Error ? error.name : 'UnknownError');
    throw new GmailExtractionError('The extraction service returned an invalid review. No sample was approved; try again.');
  }
}

export async function extractGmailExample(workspaceId: string, setup: CaptureSetupContext, current: () => boolean) {
  const body = JSON.stringify({ workspaceId, clientTurnId: crypto.randomUUID(), surfaceKey: 'lead_capture.setup', captureContext: { surface: 'lead_capture.setup', sourceId: setup.sourceId }, captureSetup: setup, message: prompt });
  if (new TextEncoder().encode(body).byteLength > 16000) throw new GmailExtractionError('The example and setup are too large to process together. Shorten the example and try again.');
  const response = await request('/api/chat/turns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  if (!response.headers.get('content-type')?.includes('text/event-stream') || !response.body) throw new GmailExtractionError(interrupted);
  let ticket: CaptureAssistantProposalTicket | undefined, completed = false;
  try {
    for await (const event of readChatStream(response.body)) {
      if (event.type === 'capture.setup') ticket = event.result;
      if (event.type === 'turn.failed') throw new GmailExtractionError(failureMessages[event.code]);
      if (event.type === 'turn.cancelled') throw new GmailExtractionError(interrupted);
      if (event.type === 'turn.completed') completed = true;
    }
  } catch (error) {
    if (error instanceof GmailExtractionError) throw error;
    throw new GmailExtractionError(interrupted);
  }
  if (!completed) throw new GmailExtractionError(interrupted);
  if (!ticket || ticket.operation !== 'extract_sample' || ticket.workspaceId !== workspaceId || ticket.target.kind !== 'source' || ticket.target.sourceId !== setup.sourceId || ticket.target.sourceVersion !== setup.sourceVersion || ticket.target.draftVersion !== setup.draftVersion) {
    throw new GmailExtractionError('No valid extraction review was prepared. Check that the example contains clear lead details and try again.');
  }
  const binding = { workspaceId, proposalId: ticket.proposalId, inputHash: ticket.inputHash };
  const get = await request(`/api/chat/lead-capture/setup?${new URLSearchParams(binding)}`);
  const review = await readProposal(get, ticket);
  if (!current() || captureSetupCanonical(review.review.base) !== captureSetupCanonical(setup)) throw new GmailExtractionError(stale);
  const confirmation = await request('/api/chat/lead-capture/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...binding, decision: 'confirm' }) });
  const result = await readProposal(confirmation, ticket, 'confirm');
  if (!current() || captureSetupCanonical(result.review.base) !== captureSetupCanonical(setup)) throw new GmailExtractionError(stale);
  if (result.receipt?.kind !== 'suggestions' || result.receipt.sampleApproved || !result.receipt.sample || result.receipt.configuration.type !== 'gmail') {
    throw new GmailExtractionError('The extraction result was incomplete. No sample was approved; try again.');
  }
  return result;
}
