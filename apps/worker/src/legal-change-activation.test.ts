import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Knex } from '@salesmora/data/database';

const mocks = vi.hoisted(() => ({ configure: vi.fn() }));
vi.mock('@salesmora/data/email/transport', () => ({ assertLegalNoticeDeliveryConfigured: mocks.configure }));
import { startLegalChangeActivation } from './legal-change-activation';

const raw = vi.fn();
const db = Object.assign({} as Knex, { raw });

describe('legal activation worker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('LEGAL_ACTIVATION_ENABLED', 'true');
    vi.stubEnv('ADMIN_LEGAL_PUBLIC_ORIGIN', 'https://salesmora.ai');
    mocks.configure.mockReturnValue('https://salesmora.ai');
    raw.mockResolvedValueOnce({ rows: [{ ready: true }] });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.resetAllMocks();
    vi.unstubAllEnvs();
  });

  it('remains disabled by default and rejects missing grants', async () => {
    vi.stubEnv('LEGAL_ACTIVATION_ENABLED', 'false');
    await (await startLegalChangeActivation(db))();
    expect(raw).not.toHaveBeenCalled();
    vi.stubEnv('LEGAL_ACTIVATION_ENABLED', 'true');
    raw.mockReset().mockResolvedValue({ rows: [{ ready: false }] });
    await expect(startLegalChangeActivation(db)).rejects.toThrow('migrations and grants');
  });

  it('rejects invalid activation and delivery configuration', async () => {
    vi.stubEnv('LEGAL_ACTIVATION_ENABLED', 'yes');
    await expect(startLegalChangeActivation(db)).rejects.toThrow('Invalid legal activation configuration');
    vi.stubEnv('LEGAL_ACTIVATION_ENABLED', 'true');
    mocks.configure.mockImplementationOnce(() => { throw Error('Notice delivery is not configured'); });
    await expect(startLegalChangeActivation(db)).rejects.toThrow('Notice delivery is not configured');
    expect(raw).not.toHaveBeenCalled();
  });

  it('uses the verified origin, avoids overlapping calls and waits on shutdown', async () => {
    let finish!: (value: { rows: { changeId: string | null }[] }) => void;
    raw.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const stop = await startLegalChangeActivation(db);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(raw).toHaveBeenCalledTimes(2);
    expect(raw).toHaveBeenLastCalledWith('SELECT public.activate_due_legal_change(?) AS "changeId"', ['https://salesmora.ai']);
    let stopped = false;
    const closing = stop().then(() => { stopped = true; });
    await Promise.resolve();
    expect(stopped).toBe(false);
    finish({ rows: [{ changeId: 'fictional-change' }] });
    await closing;
    expect(console.log).toHaveBeenCalledWith(JSON.stringify({ event: 'worker.legal_change_activated', changeId: 'fictional-change' }));
  });

  it('logs a sanitized failure without leaking database error details', async () => {
    raw.mockRejectedValueOnce(Error('sensitive database details'));
    const stop = await startLegalChangeActivation(db);
    await vi.advanceTimersByTimeAsync(0);
    expect(console.error).toHaveBeenCalledWith(JSON.stringify({ event: 'worker.legal_activation_error' }));
    await stop();
  });
});
