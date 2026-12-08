import { describe, expect, it, vi } from 'vitest';
import { enrollNewMailchimpContact, exchangeMailchimpCode, listMailchimpAudiences, mailchimpApiKeyCredential, mailchimpCallbackPath,
  mailchimpConfig, newMailchimpAttempt, openMailchimpAttempt, openMailchimpCredential, readMailchimpAccount,
  readMailchimpAudience, sealMailchimpCredential } from './mailchimp';

const workspace = '2a80c85e-8d27-4eef-8004-c6d91032ca39';
const env = {
  MAILCHIMP_CLIENT_ID: 'fixture-id', MAILCHIMP_CLIENT_SECRET: 'fixture-secret',
  MAILCHIMP_ENCRYPTION_KEY: Buffer.alloc(32, 8).toString('base64'), BETTER_AUTH_URL: 'https://example.test',
};
const config = mailchimpConfig(env)!;
const oauth = { method: 'oauth', token: 'fixture-access-token' } as const;

describe('Mailchimp setup', () => {
  it('requires HTTPS outside loopback development and consistent encryption settings', () => {
    expect(mailchimpConfig({ ...env, NODE_ENV: 'production', BETTER_AUTH_URL: 'http://127.0.0.1:3000' })).toBeNull();
    expect(mailchimpConfig({ ...env, NODE_ENV: 'development', BETTER_AUTH_URL: 'http://127.0.0.1:3000' })?.origin).toBe('http://127.0.0.1:3000');
    expect(mailchimpConfig({ ...env, MAILCHIMP_ENCRYPTION_KEY: 'invalid' })).toBeNull();
    expect(mailchimpConfig({ ...env, MAILCHIMP_CLIENT_SECRET: undefined })).toBeNull();
  });

  it('binds OAuth state to the session and seals the credential for the selected workspace', () => {
    const setup = newMailchimpAttempt(config, workspace, 'fixture-session', null);
    const url = new URL(setup.url), state = url.searchParams.get('state')!;
    expect(url.origin + url.pathname).toBe('https://login.mailchimp.com/oauth2/authorize');
    expect(url.searchParams.get('redirect_uri')).toBe(config.origin + mailchimpCallbackPath);
    expect(openMailchimpAttempt(config, setup.envelope, 'fixture-session', state)?.workspaceId).toBe(workspace);
    expect(openMailchimpAttempt(config, setup.envelope, 'other-session', state)).toBeUndefined();
    expect(openMailchimpAttempt(config, setup.envelope, 'fixture-session', 'wrong-state')).toBeUndefined();
    const sealed = sealMailchimpCredential(config, workspace, oauth);
    expect(sealed).not.toContain(oauth.token);
    expect(openMailchimpCredential(config, workspace, sealed)).toEqual(oauth);
    expect(() => openMailchimpCredential(config, 'other-workspace', sealed)).toThrow();
  });

  it('uses Mailchimp’s central OAuth API and accepts only a validated key data center', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: oauth.token }))
      .mockResolvedValueOnce(Response.json({ account_id: 'account-fixture', account_name: 'Fixture Marketing' }))
      .mockResolvedValueOnce(Response.json({ id: 'audience-fixture', name: 'Fixture Audience' }));
    await expect(exchangeMailchimpCode(config, 'fixture-code', request)).resolves.toEqual(oauth);
    expect(request.mock.calls[0][0]).toBe('https://login.mailchimp.com/oauth2/token');
    expect(request.mock.calls[0][1].body.get('redirect_uri')).toBe(config.origin + mailchimpCallbackPath);
    await expect(readMailchimpAccount(oauth, request)).resolves.toEqual({ id: 'account-fixture', name: 'Fixture Marketing' });
    expect(request.mock.calls[1][0]).toBe('https://api.mailchimp.com/3.0/?fields=account_id,account_name');
    const key = mailchimpApiKeyCredential('abcdef-us17');
    await expect(readMailchimpAudience(key, 'audience-fixture', request)).resolves.toBe('Fixture Audience');
    expect(request.mock.calls[2][0]).toBe('https://us17.api.mailchimp.com/3.0/lists/audience-fixture?fields=id,name');
    expect(request.mock.calls[2][1]).toMatchObject({ redirect: 'error', cache: 'no-store', headers: { Authorization: 'Bearer abcdef-us17' } });
    expect(() => mailchimpApiKeyCredential('abcdef-untrusted.test')).toThrow();
  });

  it('loads paginated audience names and refuses mismatched audience responses', async () => {
    const lists = Array.from({ length: 250 }, (_, index) => ({ id: `list-${index}`, name: `List ${index}` }));
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ lists, total_items: 251 }))
      .mockResolvedValueOnce(Response.json({ lists: [{ id: 'last', name: 'Last audience' }], total_items: 251 }))
      .mockResolvedValueOnce(Response.json({ id: 'different', name: 'Different audience' }));
    const results = await listMailchimpAudiences(oauth, request);
    expect(results).toHaveLength(251);
    expect(results.at(-1)).toEqual({ id: 'last', label: 'Last audience' });
    expect(request.mock.calls[1][0]).toContain('offset=250');
    await expect(readMailchimpAudience(oauth, 'last', request)).rejects.toMatchObject({ status: 404 });
  });
});

describe('Mailchimp enrollment', () => {
  const contact = { email: 'contact@example.test', name: '  Ana   García Márquez  ' };
  const fields = [
    { tag: 'FNAME', name: 'First Name', type: 'text' },
    { tag: 'LNAME', name: 'Last Name', type: 'text' },
  ];

  it.each([[false, 'subscribed'], [true, 'pending']] as const)(
    'creates a new contact according to double opt-in %s', async (double_optin, status) => {
      const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockResolvedValueOnce(Response.json({ id: 'test-audience', double_optin }))
        .mockResolvedValueOnce(Response.json({ merge_fields: fields }))
        .mockResolvedValueOnce(Response.json({ status }));
      await enrollNewMailchimpContact(oauth, 'test-audience', contact, request);
      expect(request.mock.calls[0][0]).toMatch(/\/lists\/test-audience\/members\/[a-f0-9]{32}\?fields=id$/);
      expect(request.mock.calls[1][0]).toBe('https://api.mailchimp.com/3.0/lists/test-audience?fields=id,double_optin');
      expect(request.mock.calls[2][0]).toContain('/lists/test-audience/merge-fields?');
      expect(request.mock.calls[3][0]).toBe('https://api.mailchimp.com/3.0/lists/test-audience/members');
      expect(request.mock.calls[3][1].method).toBe('POST');
      expect(JSON.parse(request.mock.calls[3][1].body)).toEqual({
        email_address: contact.email, status, merge_fields: { FNAME: 'Ana', LNAME: 'García Márquez' },
      });
    },
  );

  it.each([
    { name: 'Madonna', fields, expected: { FNAME: 'Madonna' } },
    { name: 'Ana García', fields: [{ tag: 'GIVEN', name: 'First Name', type: 'text' }], expected: { GIVEN: 'Ana' } },
    { name: 'Ana García', fields: [{ tag: 'LNAME', name: 'Number', type: 'number' }], expected: undefined },
  ])('writes only available text fields for $name', async ({ name, fields, expected }) => {
    const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ id: 'test-audience', double_optin: false }))
      .mockResolvedValueOnce(Response.json({ merge_fields: fields }))
      .mockResolvedValueOnce(Response.json({ status: 'subscribed' }));
    await enrollNewMailchimpContact(oauth, 'test-audience', { ...contact, name }, request);
    expect(JSON.parse(request.mock.calls[3][1].body).merge_fields).toEqual(expected);
  });

  it('does not write with missing opt-in settings or settings from a different audience', async () => {
    for (const settings of [{ id: 'test-audience' }, { id: 'other-audience', double_optin: false }]) {
      const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockResolvedValueOnce(Response.json(settings))
        .mockResolvedValueOnce(Response.json({ merge_fields: fields }));
      await expect(enrollNewMailchimpContact(oauth, 'test-audience', contact, request)).rejects.toThrow();
      expect(request).toHaveBeenCalledTimes(3);
    }
  });

  it('leaves an existing contact untouched and never creates one after a failed lookup', async () => {
    const existing = vi.fn().mockResolvedValueOnce(Response.json({ id: 'existing-member' }));
    await enrollNewMailchimpContact(oauth, 'test-audience', contact, existing);
    expect(existing).toHaveBeenCalledTimes(1);
    const limited = vi.fn().mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '60' } }));
    await expect(enrollNewMailchimpContact(oauth, 'test-audience', contact, limited)).rejects.toMatchObject({ status: 429, retryAfter: '60' });
    expect(limited).toHaveBeenCalledTimes(1);
  });
});
