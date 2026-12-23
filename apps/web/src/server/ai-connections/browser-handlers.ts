import 'server-only';
import { cookies } from 'next/headers';
import { aiConsentSubmissionSchema } from '@salesmora/contracts';
import { getSession } from '../auth/session';
import { gated } from './runtime';
import { completeFlow, continueFlow, flowCookie, flowId, invalidFlow, readFlow } from './browser-flow';

export const authorize = gated(
  async (provider, request) => continueFlow(provider, await provider.authorize(request)),
  true,
);

export const resume = gated(async (provider, request) => {
  const params = new URL(request.url).searchParams;
  const id = flowId.safeParse(params.get('flow'));
  if (!id.success || params.size !== 1) return invalidFlow();
  const query = readFlow((await cookies()).get(flowCookie(id.data))?.value);
  if (!query || !(await getSession())) return invalidFlow();
  return continueFlow(provider, await provider.resumeLogin(request, query), id.data);
}, true);

export const decision = gated(async (provider, request) => {
  if (
    request.headers.get('origin') !== new URL(provider.resource).origin ||
    request.headers.get('content-type')?.split(';')[0] !== 'application/json'
  )
    return invalidFlow();
  const { flow, workspaceId, decision, ...grants } = aiConsentSubmissionSchema.parse(await request.json());
  const query = readFlow((await cookies()).get(flowCookie(flow))?.value);
  if (!query) return invalidFlow();
  const session = await getSession();
  if (!session) return invalidFlow();
  const result = await provider.consent(
    request,
    { userId: session.user.id, sessionId: session.session.id, workspaceId, query },
    decision,
    grants,
  );
  return completeFlow(provider, flow, query, result, decision.accept);
}, true);
