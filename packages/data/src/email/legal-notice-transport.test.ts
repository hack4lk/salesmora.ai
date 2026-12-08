import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendLegalNoticeEmail } from './transport';

const origin = 'https://salesmora.ai';
const message = {
  to: 'recipient@example.test', subject: 'Fictional notice', text: 'Example', html: '<p>Example</p>',
  idempotencyKey: 'legal-change-12345678-1234-4234-8234-123456789abc',
  firstAttemptAt: new Date('2026-12-01T12:00:00Z'),
};
const fetcher = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(message.firstAttemptAt);
  vi.stubEnv('LEGAL_NOTICE_DELIVERY_ENABLED', 'true');
  vi.stubEnv('EMAIL_PROVIDER', 'resend');
  vi.stubEnv('EMAIL_FROM', 'SalesMora <no-reply@example.test>');
  vi.stubEnv('RESEND_API_KEY', 'fictional-key');
  vi.stubGlobal('fetch', fetcher);
  fetcher.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ id: 'fictional-receipt' }))));
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('legal notice transport', () => {
  it('uses the same Resend payload and idempotency key on retry', async () => {
    expect(await sendLegalNoticeEmail(message, origin)).toEqual({ providerMessageId: 'fictional-receipt' });
    await sendLegalNoticeEmail(message, origin);
    expect(fetcher.mock.calls[0][0]).toBe('https://api.resend.com/emails');
    expect(fetcher.mock.calls[0][1].headers['Idempotency-Key']).toBe(message.idempotencyKey);
    expect(fetcher.mock.calls[0][1].body).toBe(fetcher.mock.calls[1][1].body);
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).not.toHaveProperty('firstAttemptAt');
  });

  it('refuses disabled, SMTP, unsafe origin, and invalid key requests', async () => {
    vi.stubEnv('LEGAL_NOTICE_DELIVERY_ENABLED', 'false');
    await expect(sendLegalNoticeEmail(message, origin)).rejects.toThrow('enabled Resend');
    vi.stubEnv('LEGAL_NOTICE_DELIVERY_ENABLED', 'true');
    vi.stubEnv('EMAIL_PROVIDER', 'mailpit');
    await expect(sendLegalNoticeEmail(message, origin)).rejects.toThrow('enabled Resend');
    vi.stubEnv('EMAIL_PROVIDER', 'resend');
    await expect(sendLegalNoticeEmail(message, 'http://localhost:3000')).rejects.toThrow('secure public origin');
    await expect(sendLegalNoticeEmail(message, `${origin}/path`)).rejects.toThrow('secure public origin');
    await expect(sendLegalNoticeEmail({ ...message, idempotencyKey: 'unstable' }, origin)).rejects.toThrow('stable delivery key');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('refuses invalid, future, or 23-hour-old attempts and masks provider errors', async () => {
    for (const firstAttemptAt of [new Date('invalid'), new Date(Date.now() + 1), new Date(Date.now() - 23 * 60 * 60 * 1000)]) {
      await expect(sendLegalNoticeEmail({ ...message, firstAttemptAt }, origin)).rejects.toThrow('window expired');
    }
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockRejectedValue(new Error('private provider details'));
    await expect(sendLegalNoticeEmail(message, origin)).rejects.toThrow('Email delivery is temporarily unavailable.');
  });
});
