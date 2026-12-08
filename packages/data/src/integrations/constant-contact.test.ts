import { describe, expect, it, vi } from 'vitest';
import { constantContactCallbackPath, constantContactConfig, enrollNewConstantContact, exchangeConstantContactCode, listConstantContactDestinations,
  newConstantContactAttempt, openConstantContactAttempt, openConstantContactCredential, readConstantContactList,
  refreshConstantContactToken, sealConstantContactCredential } from './constant-contact';

const settings = {
  CONSTANT_CONTACT_CLIENT_ID: 'fictional-id', CONSTANT_CONTACT_CLIENT_SECRET: 'fictional-secret',
  CONSTANT_CONTACT_ENCRYPTION_KEY: Buffer.alloc(32, 4).toString('base64'), BETTER_AUTH_URL: 'http://127.0.0.1:3000',
};
const config = constantContactConfig(settings)!;
const workspaceId = 'c33f203f-4b08-495b-9e37-36a487f83425';
const listId = 'b43e12c5-b49e-4b5e-b7fa-ee25c982bb41';
const otherList = 'e40002b0-cf8e-4f3a-8cbb-5c3f10551b02';
const tokenReply = { token_type: 'Bearer', scope: 'contact_data offline_access', access_token: 'fictional-access', refresh_token: 'fictional-refresh', expires_in: '86400' };

describe('Constant Contact setup', () => {
  it('binds authorization to the session and protects credentials by workspace', () => {
    expect(constantContactConfig({ ...settings, NODE_ENV: 'production' })).toBeNull();
    expect(constantContactConfig({ ...settings, CONSTANT_CONTACT_ENCRYPTION_KEY: 'invalid' })).toBeNull();
    expect(constantContactConfig({ ...settings, CONSTANT_CONTACT_CLIENT_SECRET: undefined })).toBeNull();
    const attempt = newConstantContactAttempt(config, workspaceId, 'fixture-session', null);
    const url = new URL(attempt.url), state = url.searchParams.get('state')!;
    expect(url.origin).toBe('https://authz.constantcontact.com');
    expect(url.searchParams.get('scope')).toBe('contact_data offline_access');
    expect(url.searchParams.get('redirect_uri')).toBe(config.origin + constantContactCallbackPath);
    expect(openConstantContactAttempt(config, attempt.envelope, 'fixture-session', state)?.workspaceId).toBe(workspaceId);
    expect(openConstantContactAttempt(config, attempt.envelope, 'other-session', state)).toBeUndefined();
    expect(openConstantContactAttempt(config, attempt.envelope, 'fixture-session', 'wrong-state')).toBeUndefined();
    const tokens = { accessToken: 'access', refreshToken: 'refresh', expiresAt: Date.now() + 1000 };
    const envelope = sealConstantContactCredential(config, workspaceId, tokens);
    expect(openConstantContactCredential(config, workspaceId, envelope)).toEqual(tokens);
    expect(() => openConstantContactCredential(config, listId, envelope)).toThrow();
  });

  it('uses basic auth at the token endpoint and keeps the rotated refresh token', async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json(tokenReply))
      .mockResolvedValueOnce(Response.json({ ...tokenReply, refresh_token: 'rotated' }))
      .mockResolvedValueOnce(Response.json({ error: 'invalid_grant' }, { status: 400 }));
    const initial = await exchangeConstantContactCode(config, 'fixture-code', request);
    expect(request.mock.calls[0][0]).toBe('https://authz.constantcontact.com/oauth2/default/v1/token');
    expect(request.mock.calls[0][1]).toMatchObject({ method: 'POST', redirect: 'error', cache: 'no-store' });
    expect(request.mock.calls[0][1].headers.Authorization).toBe(`Basic ${Buffer.from('fictional-id:fictional-secret').toString('base64')}`);
    expect(request.mock.calls[0][1].body.get('code')).toBe('fixture-code');
    await expect(refreshConstantContactToken(config, initial.refreshToken, request)).resolves.toMatchObject({ refreshToken: 'rotated' });
    expect(request.mock.calls[1][1].body.get('refresh_token')).toBe(initial.refreshToken);
    await expect(refreshConstantContactToken(config, initial.refreshToken, request)).rejects.toMatchObject({ status: 401 });
  });

  it('rejects a token with incomplete scopes', async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ ...tokenReply, scope: 'account_read offline_access' }));
    await expect(exchangeConstantContactCode(config, 'fictional-code', request)).rejects.toMatchObject({ status: 403 });
  });

  it('lists active email lists and tests a list using read-only requests', async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ lists: [{ list_id: listId, name: 'Fictional list' }], _links: { next: { href: '/v3/contact_lists?cursor=next' } } }))
      .mockResolvedValueOnce(Response.json({ lists: [{ list_id: otherList, name: 'More contacts' }] }))
      .mockResolvedValueOnce(Response.json({ list_id: listId, name: 'Fictional list' }))
      .mockResolvedValueOnce(Response.json({ list_id: otherList, name: 'Mismatched list' }));
    await expect(listConstantContactDestinations('fictional-token', request)).resolves.toEqual([
      { id: listId, label: 'Fictional list' }, { id: otherList, label: 'More contacts' },
    ]);
    expect(request.mock.calls[0][0]).toBe('https://api.cc.email/v3/contact_lists?status=active&channel_type=email&limit=1000');
    expect(request.mock.calls[1][0]).toBe('https://api.cc.email/v3/contact_lists?cursor=next');
    await expect(readConstantContactList('fictional-token', listId, request)).resolves.toBe('Fictional list');
    await expect(readConstantContactList('fictional-token', listId, request)).rejects.toMatchObject({ status: 404 });
    expect(request.mock.calls[2][0]).toBe(`https://api.cc.email/v3/contact_lists/${listId}`);
    expect(request.mock.calls.every(([, options]) => !options.method && options.redirect === 'error')).toBe(true);
  });

  it('never sends bearer credentials to an unexpected pagination URL', async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ lists: [], _links: { next: { href: 'https://outside.example/v3/contact_lists' } } }));
    await expect(listConstantContactDestinations('fictional-token', request)).rejects.toMatchObject({ status: 422 });
    expect(request).toHaveBeenCalledOnce();
  });
});

describe('Constant Contact enrollment', () => {
  const contact = { email: 'new+contact@example.test', name: '  Mía   de León  ' };

  it('creates a new contact on the chosen list with split names and explicit permission', async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ contacts: [] }))
      .mockResolvedValueOnce(new Response(null, { status: 201 }));
    await expect(enrollNewConstantContact('fictional-token', listId, contact, request)).resolves.toBe('created');
    const [lookup, create] = request.mock.calls;
    expect(lookup[0]).toBe('https://api.cc.email/v3/contacts?email=new%2Bcontact%40example.test&status=all');
    expect(lookup[1].method).toBeUndefined();
    expect(create[0]).toBe('https://api.cc.email/v3/contacts');
    expect(create[1]).toMatchObject({ method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer fictional-token' } });
    expect(JSON.parse(create[1].body)).toEqual({
      email_address: { address: contact.email, permission_to_send: 'explicit' },
      create_source: 'Contact', first_name: 'Mía', last_name: 'de León', list_memberships: [listId],
    });
  });

  it.each(['unsubscribed', 'deleted', 'explicit', 'pending_confirmation'])('leaves an existing %s address alone', async status => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ contacts: [{ email_address: { permission_to_send: status } }] }));
    await expect(enrollNewConstantContact('fictional-token', listId, contact, request)).resolves.toBe('skipped');
    expect(request).toHaveBeenCalledOnce();
  });

  it('does not follow a duplicate create with an update', async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ contacts: [] }))
      .mockResolvedValueOnce(new Response(null, { status: 409 }));
    await expect(enrollNewConstantContact('fictional-token', listId, contact, request)).resolves.toBe('skipped');
    expect(request).toHaveBeenCalledTimes(2);
  });
});
