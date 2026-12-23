import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { aiConsentSubmissionSchema } from '@salesmora/contracts';
import type { createAIProvider } from './provider';
import { aiAuthorizationRequest } from './clients';

export type AIProvider = ReturnType<typeof createAIProvider>;
export const flowId = aiConsentSubmissionSchema.shape.flow;
export const flowCookie = (id: string) => '__Host-salesmora-ai-' + flowId.parse(id);
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;
export const privateHeaders = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
export const invalidFlow = () =>
  NextResponse.json(
    { error: 'Restart the connection from your AI app.' },
    { status: 400, headers: privateHeaders },
  );

// The browser URL contains only a per-tab identifier. Keep the provider's
// signed parameters in a short-lived HTTP-only cookie, including through login.
export async function continueFlow(provider: AIProvider, result: Response, previous?: string) {
  if (result.status >= 400) return invalidFlow();
  const origin = new URL(provider.resource).origin;
  const address = result.headers.get('location') ?? (await result.json()).url;
  if (typeof address !== 'string') return invalidFlow();
  const target = new URL(address, origin);
  if (
    target.origin !== origin ||
    target.username ||
    target.password ||
    target.hash ||
    ![provider.consentPage, provider.loginPage].includes(target.pathname) ||
    (previous && target.pathname !== provider.consentPage)
  )
    return invalidFlow();
  const query = target.search.slice(1);
  const encoded = Buffer.from(query).toString('base64url');
  if (!query || encoded.length > 3700) return invalidFlow();
  const id = previous ?? randomUUID();
  const response = NextResponse.redirect(new URL(target.pathname + '?flow=' + id, origin), {
    status: 303,
    headers: privateHeaders,
  });
  response.cookies.set(flowCookie(id), encoded, { ...cookieOptions, maxAge: 600 });
  return response;
}

export function readFlow(value?: string) {
  if (!value || value.length > 3700 || !/^[\w-]+$/.test(value)) return;
  return Buffer.from(value, 'base64url').toString('utf8');
}

export async function completeFlow(
  provider: AIProvider,
  id: string,
  query: string,
  result: Response,
  accept: boolean,
) {
  if (!result.ok) return invalidFlow();
  const params = new URLSearchParams(query);
  const request = aiAuthorizationRequest(params, provider.resource);
  const { url } = await result.json();
  if (!request || typeof url !== 'string') return invalidFlow();
  const callback = new URL(url);
  if (
    callback.origin + callback.pathname !== request.redirect ||
    callback.username ||
    callback.password ||
    callback.hash ||
    callback.searchParams.get('state') !== params.get('state') ||
    (accept
      ? !callback.searchParams.get('code') ||
        callback.searchParams.get('iss') !== new URL(provider.resource).origin
      : callback.searchParams.get('error') !== 'access_denied')
  )
    return invalidFlow();
  const response = NextResponse.json({ url: callback.href }, { headers: privateHeaders });
  response.cookies.set(flowCookie(id), '', { ...cookieOptions, maxAge: 0 });
  return response;
}
