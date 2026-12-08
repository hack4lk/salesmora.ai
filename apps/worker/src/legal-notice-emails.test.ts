import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Knex } from '@salesmora/data/database';

const mocks = vi.hoisted(() => ({ process: vi.fn(), configure: vi.fn(), send: vi.fn() }));
vi.mock('@salesmora/data/legal-notice-delivery', () => ({ processLegalNoticeDeliveries: mocks.process }));
vi.mock('@salesmora/data/email/transport', () => ({
  assertLegalNoticeDeliveryConfigured: mocks.configure,
  sendLegalNoticeEmail: mocks.send,
}));
import { startLegalNoticeEmails } from './legal-notice-emails';

const raw = vi.fn();
const db = Object.assign({} as Knex, { raw });

describe('legal notice worker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('LEGAL_NOTICE_DELIVERY_ENABLED', 'true');
    vi.stubEnv('ADMIN_LEGAL_PUBLIC_ORIGIN', 'https://salesmora.ai');
    mocks.configure.mockReturnValue('https://salesmora.ai');
    mocks.process.mockResolvedValue({ accepted: 0, retryPending: 0, needsAttention: 0 });
    raw.mockResolvedValue({ rows: [{ ready: true }] });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.resetAllMocks();
    vi.unstubAllEnvs();
  });

  it('does not start while disabled and rejects incomplete grants', async () => {
    vi.stubEnv('LEGAL_NOTICE_DELIVERY_ENABLED', 'false');
    await (await startLegalNoticeEmails(db))();
    expect(raw).not.toHaveBeenCalled();
    vi.stubEnv('LEGAL_NOTICE_DELIVERY_ENABLED', 'true');
    raw.mockResolvedValue({ rows: [{ ready: false }] });
    await expect(startLegalNoticeEmails(db)).rejects.toThrow('migrations and grants');
    expect(mocks.process).not.toHaveBeenCalled();
  });

  it('sends through the configured origin and reports retry or attention counts without message data', async () => {
    const message = { to: 'private@example.test', idempotencyKey: 'fixture' };
    mocks.process.mockImplementationOnce(async (_db, _origin, send, _limit, onAttention) => {
      await send(message);
      onAttention({ deliveryId: 'fictional-delivery', issue: 'email_changed' });
      return { accepted: 0, retryPending: 1, needsAttention: 1 };
    });
    mocks.send.mockResolvedValue({ providerMessageId: 'fixture' });
    const stop = await startLegalNoticeEmails(db);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.send).toHaveBeenCalledWith(message, 'https://salesmora.ai');
    expect(console.log).toHaveBeenCalledWith(JSON.stringify({
      event: 'worker.legal_notice_delivery_status', accepted: 0, retryPending: 1, needsAttention: 1,
    }));
    expect(console.error).toHaveBeenCalledWith(JSON.stringify({
      event: 'worker.legal_notice_needs_attention', deliveryId: 'fictional-delivery', issue: 'email_changed',
    }));
    await stop();
  });

  it('does not overlap runs and waits for an in-flight batch on shutdown', async () => {
    let finish!: (value: { accepted: number; retryPending: number; needsAttention: number }) => void;
    mocks.process.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const stop = await startLegalNoticeEmails(db);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(mocks.process).toHaveBeenCalledOnce();
    let stopped = false;
    const closing = stop().then(() => { stopped = true; });
    await Promise.resolve();
    expect(stopped).toBe(false);
    finish({ accepted: 0, retryPending: 0, needsAttention: 0 });
    await closing;
    expect(stopped).toBe(true);
  });
});
