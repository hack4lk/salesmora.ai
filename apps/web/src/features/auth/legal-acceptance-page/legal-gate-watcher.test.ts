import { afterEach, expect, it, vi } from 'vitest';

const effects = vi.hoisted(() => ({ mount: undefined as (() => (() => void) | undefined) | undefined }));
vi.mock('react', () => ({ useEffect: (effect: () => (() => void) | undefined) => { effects.mount = effect; } }));

import { LegalGateWatcher } from './legal-gate-watcher';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  ['/settings/billing', false],
  ['/home', true],
])('checks the current path %s when an earlier status check finishes', async (pathname, redirects) => {
  vi.useFakeTimers();
  const replace = vi.fn();
  const location = { pathname: '/home', replace };
  vi.stubGlobal('window', { location, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: vi.fn(), removeEventListener: vi.fn() });
  let resolveResponse: (response: Response) => void = () => { throw Error('Status check did not start'); };
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { resolveResponse = resolve; })));
  LegalGateWatcher();
  const cleanup = effects.mount?.();
  location.pathname = pathname;
  const response = Response.json({ required: true });
  const json = vi.spyOn(response, 'json');
  resolveResponse(response);
  await vi.waitFor(() => expect(json).toHaveBeenCalledOnce());
  await json.mock.results[0].value;
  await Promise.resolve();
  if (redirects) expect(replace).toHaveBeenCalledExactlyOnceWith('/legal-acceptance');
  else expect(replace).not.toHaveBeenCalled();
  cleanup?.();
});
