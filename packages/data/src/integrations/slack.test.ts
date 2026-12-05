import { describe, expect, it, vi } from 'vitest';
import { exchangeSlackCode, newSlackAttempt, openSlackAttempt, openSlackWebhook, postSlackMessage, sealSlackWebhook, slackConfig, slackConsentUrl } from './slack';
import { slackAlertText } from './slack-deliveries';

const workspaceId = '00000000-0000-4000-8000-000000000001';
const leadId = '00000000-0000-4000-8000-000000000002';
const env = { SLACK_INTEGRATION_ENABLED: 'true', SLACK_CLIENT_ID: '1234.5678', SLACK_CLIENT_SECRET: 'fictional',
  SLACK_INTEGRATION_ENCRYPTION_KEY: Buffer.alloc(32, 3).toString('base64'), BETTER_AUTH_URL: 'https://salesmora.example.test' };
const config = slackConfig(env)!;
const webhook = 'https://hooks.slack.com/services/T1234/B1234/fictional';
const grant = { ok: true, scope: 'incoming-webhook', team: { id: 'T1234', name: 'Fixture team' },
  incoming_webhook: { channel: '#dispatch', channel_id: 'C1234', url: webhook } };

describe('Slack authorization', () => {
  it('requires HTTPS, validates the OAuth state and requests only the incoming webhook scope', () => {
    expect(slackConfig({ ...env, BETTER_AUTH_URL: 'http://localhost:3000' })).toBeNull();
    const { attempt, cookie } = newSlackAttempt(config, workspaceId, 'session', null);
    expect(openSlackAttempt(config, cookie, 'session', attempt.state)).toEqual(attempt);
    expect(openSlackAttempt(config, cookie, 'other session', attempt.state)).toBeNull();
    expect(openSlackAttempt(config, cookie, 'session', 'forged')).toBeNull();
    const consent = new URL(slackConsentUrl(config, attempt));
    expect(consent.origin).toBe('https://slack.com');
    expect(consent.searchParams.get('scope')).toBe('incoming-webhook');
    expect(consent.searchParams.get('redirect_uri')).toBe(env.BETTER_AUTH_URL + '/api/integrations/slack/oauth/callback');
  });
  it('uses the channel Slack authorized and rejects invalid webhook destinations', async () => {
    const consent = vi.fn().mockResolvedValueOnce(Response.json(grant))
      .mockResolvedValueOnce(Response.json({ ...grant, incoming_webhook: { ...grant.incoming_webhook, url: webhook.replace('hooks.slack.com', 'untrusted.example') } }))
      .mockResolvedValueOnce(Response.json({ ...grant, team: { ...grant.team, id: 'T9876' } }));
    await expect(exchangeSlackCode(config, 'code', consent)).resolves.toEqual({ teamName: 'Fixture team', channelId: 'C1234', channelName: '#dispatch', webhook });
    await expect(exchangeSlackCode(config, 'code', consent)).rejects.toThrow('invalid webhook');
    await expect(exchangeSlackCode(config, 'code', consent)).rejects.toThrow('invalid webhook');
  });
  it('encrypts the webhook and binds it to its SalesMora workspace', () => {
    const envelope = sealSlackWebhook(config, workspaceId, webhook);
    expect(envelope).not.toContain(webhook);
    expect(openSlackWebhook(config, workspaceId, envelope)).toBe(webhook);
    expect(() => openSlackWebhook(config, leadId, envelope)).toThrow();
  });
});

describe('Slack webhook delivery', () => {
  it('honors Retry-After and distinguishes revoked and uncertain delivery', async () => {
    const request = vi.fn().mockResolvedValueOnce(new Response('ok')).mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '42' } }))
      .mockResolvedValueOnce(new Response('channel_is_archived', { status: 410 })).mockRejectedValueOnce(new Error('Network timeout'));
    await expect(postSlackMessage(webhook, 'Test alert', request)).resolves.toEqual({ status: 'sent' });
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ text: 'Test alert', unfurl_links: false, unfurl_media: false });
    await expect(postSlackMessage(webhook, 'Test alert', request)).resolves.toEqual({ status: 'rate-limited', delaySeconds: 42 });
    await expect(postSlackMessage(webhook, 'Test alert', request)).resolves.toEqual({ status: 'reconnect' });
    await expect(postSlackMessage(webhook, 'Test alert', request)).resolves.toEqual({ status: 'uncertain' });
  });
  it('uses internal references and stops Slack markup in alert references', () => {
    const lead = slackAlertText(config.origin, workspaceId, { kind: 'captured-lead', sourceKey: leadId, leadId, reference: 'LD-0042' });
    expect(lead).toBe(`New captured lead · LD-0042\n<${config.origin}/leads/${leadId}?workspace=${workspaceId}|Open in SalesMora>`);
    const failure = slackAlertText(config.origin, workspaceId, { kind: 'google-calendar-failed', sourceKey: 'event', reference: '<!channel>' });
    expect(failure).toContain('&lt;!channel&gt;');
    expect(failure).toContain('/integrations?workspace=' + workspaceId + '&amp;integration=google-calendar');
  });
});
