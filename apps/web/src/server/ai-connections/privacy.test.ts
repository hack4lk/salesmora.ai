import { expect, it, vi } from 'vitest';
import config from '../../../next.config';

vi.mock('../lead-capture/public-config', () => ({ capturePublicConfig: () => undefined }));

it('omits OAuth, browser flow and tool requests from Next request logging', () => {
  const logging = config.logging;
  if (!logging || !logging.incomingRequests || typeof logging.incomingRequests !== 'object')
    throw Error('Missing log exclusions');
  const patterns = logging.incomingRequests.ignore ?? [];
  for (const path of [
    '/api/auth/oauth2/authorize?state=fixture',
    '/api/auth/oauth2/register',
    '/api/auth/oauth2/token',
    '/api/auth/jwks',
    '/api/mcp?trace=fixture',
    '/ai-connections/consent?flow=fixture',
    '/ai-connections/decision',
    '/api/ai-connections?workspace=fixture',
    '/.well-known/oauth-protected-resource/api/mcp',
  ]) {
    expect(
      patterns.some((pattern) => pattern.test(path)),
      path,
    ).toBe(true);
  }
});

it('protects the connection and credential routes from referrer and cache disclosure', async () => {
  const routes = await config.headers!();
  for (const path of [
    '/api/mcp',
    '/api/ai-connections',
    '/ai-connections/:path*',
    '/api/auth/oauth2/:path*',
    '/api/auth/jwks',
  ]) {
    expect(routes.find((r) => r.source === path)?.headers).toEqual(
      expect.arrayContaining([
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Cache-Control', value: expect.stringContaining('no-store') },
      ]),
    );
  }
});
