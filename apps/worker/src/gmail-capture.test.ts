import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabase } from '@salesmora/data';
import { claimGmailMailbox, claimGmailMessage, type GmailWorkerScope } from '@salesmora/data/lead-capture/gmail-sync-store';
import { startGmailCapture, type GmailCaptureDependencies } from './gmail-capture';

vi.mock('@salesmora/data/lead-capture/gmail-sync-store', async importOriginal => ({
  ...await importOriginal<typeof import('@salesmora/data/lead-capture/gmail-sync-store')>(),
  claimGmailMailbox: vi.fn(),
  claimGmailMessage: vi.fn(),
}));

const db = createDatabase('postgres://fictional:fictional@127.0.0.1:1/gmail_test');
const scope = (): GmailWorkerScope => ({ workspaceId: randomUUID(), sourceIds: [randomUUID()] });
const dependencies = (): GmailCaptureDependencies => ({
  beforeScope: vi.fn().mockResolvedValue(undefined),
  grant: vi.fn(),
  sync: { profile: vi.fn(), history: vi.fn(), recovery: vi.fn() },
  messages: vi.fn(),
  extract: vi.fn(),
});
let stop: (() => Promise<void>) | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(claimGmailMailbox).mockResolvedValue(null);
  vi.mocked(claimGmailMessage).mockResolvedValue(null);
});
afterEach(async () => {
  await stop?.(); stop = undefined;
  vi.useRealTimers(); vi.clearAllMocks(); vi.restoreAllMocks();
});
afterAll(() => db.destroy());

describe('dynamic Gmail worker scope', () => {
  it('starts idle and discovers new workspaces and sources without a restart', async () => {
    const first = scope(), second = scope(), deps = dependencies();
    const discover = vi.fn<() => Promise<GmailWorkerScope[]>>().mockResolvedValue([]);
    stop = startGmailCapture(db, discover, deps);
    await vi.advanceTimersByTimeAsync(0);
    expect(claimGmailMailbox).not.toHaveBeenCalled();
    discover.mockResolvedValue([first]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(claimGmailMailbox).toHaveBeenLastCalledWith(db, first);
    const updated = { ...first, sourceIds: [...first.sourceIds, ...Array.from({ length: 1000 }, () => randomUUID())] };
    discover.mockResolvedValue([updated, second]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(deps.beforeScope).toHaveBeenCalledWith(updated);
    expect(claimGmailMessage).toHaveBeenLastCalledWith(db, second);
    expect(deps.grant).not.toHaveBeenCalled();
    await stop();
    const calls = discover.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10000);
    expect(discover).toHaveBeenCalledTimes(calls);
  });

  it('logs discovery failures without processing stale scopes and retries next tick', async () => {
    const failure = vi.spyOn(console, 'error').mockImplementation(() => {});
    const current = scope(), deps = dependencies();
    const discover = vi.fn<() => Promise<GmailWorkerScope[]>>()
      .mockRejectedValueOnce(new Error('Fictional database failure')).mockResolvedValue([current]);
    stop = startGmailCapture(db, discover, deps);
    await vi.advanceTimersByTimeAsync(0);
    expect(failure).toHaveBeenCalledWith(JSON.stringify({ event: 'worker.gmail_capture_error' }));
    expect(claimGmailMailbox).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(claimGmailMailbox).toHaveBeenCalledWith(db, current);
  });

  it('drains an in-flight discovery without starting mailbox work after shutdown', async () => {
    let resolve: ((scopes: GmailWorkerScope[]) => void) | undefined;
    const discovery = new Promise<GmailWorkerScope[]>(done => { resolve = done; });
    const deps = dependencies();
    stop = startGmailCapture(db, () => discovery, deps);
    const stopped = stop();
    resolve?.([scope()]);
    await stopped;
    expect(deps.beforeScope).not.toHaveBeenCalled();
    expect(claimGmailMailbox).not.toHaveBeenCalled();
  });
});
