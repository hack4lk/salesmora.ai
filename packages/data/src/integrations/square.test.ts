import { describe, expect, it, vi } from 'vitest';
import {
  exchangeSquareCode, listSquareLocations, newSquareAttempt, openSquareAttempt, openSquareCredential, readSquareLocation,
  publishSquareInvoice, readSquareMerchant, refreshSquareToken, sealSquareCredential, squareCallbackPath, squareCheckoutAllowedForWorkspace,
  squareCheckoutEnabled, squareConfig, squareEstimateDepositEnabled, verifySquareCheckoutScopes,
} from './square';

const workspaceId = '5c746859-fc36-4540-984c-9fe31af9f76d';
const otherWorkspace = '5c746859-fc36-4540-984c-9fe31af9f769';
const env = {
  SQUARE_ENABLED: 'true', BETTER_AUTH_URL: 'https://staging.example.test',
  SQUARE_SANDBOX_APPLICATION_ID: 'sandbox-sq0idb-fixture', SQUARE_SANDBOX_APPLICATION_SECRET: 'fixture-secret',
  SQUARE_ENCRYPTION_KEY: Buffer.alloc(32, 6).toString('base64'),
};
const config = squareConfig(env)!;
const token = {
  access_token: 'fixture-access', refresh_token: 'fixture-refresh', merchant_id: 'fixture-merchant',
  token_type: 'bearer', expires_at: new Date(Date.now() + 3600_000).toISOString(),
};
const credential = {
  accessToken: token.access_token, refreshToken: token.refresh_token, merchantId: token.merchant_id, expiresAt: Date.parse(token.expires_at),
};
const location = {
  id: 'ABC123', merchant_id: token.merchant_id, status: 'ACTIVE', currency: 'USD',
  capabilities: ['CREDIT_CARD_PROCESSING'], name: 'Fixture office',
};

describe('Square Sandbox setup', () => {
  it('uses the Sandbox host and a single read scope, and binds the attempt to the current session', () => {
    expect(squareConfig({ ...env, SQUARE_SANDBOX_APPLICATION_ID: 'sq0idp-production' })).toBeNull();
    expect(squareConfig({ ...env, BETTER_AUTH_URL: 'http://staging.example.test' })).toBeNull();
    const attempt = newSquareAttempt(config, workspaceId, 'fixture-session', null);
    const url = new URL(attempt.url);
    const state = url.searchParams.get('state')!;
    expect(url.origin).toBe('https://connect.squareupsandbox.com');
    expect(url.searchParams.get('scope')).toBe('MERCHANT_PROFILE_READ');
    expect(url.searchParams.get('redirect_uri')).toBe(config.origin + squareCallbackPath);
    expect(openSquareAttempt(config, attempt.envelope, 'fixture-session', state)?.workspaceId).toBe(workspaceId);
    expect(openSquareAttempt(config, attempt.envelope, 'different-session', state)).toBeUndefined();
    expect(openSquareAttempt(config, attempt.envelope, 'fixture-session', 'wrong-state')).toBeUndefined();
  });

  it('encrypts credentials for the application and workspace', () => {
    const stored = sealSquareCredential(config, workspaceId, credential);
    expect(openSquareCredential(config, workspaceId, stored)).toEqual(credential);
    expect(() => openSquareCredential(config, otherWorkspace, stored)).toThrow();
    expect(() => openSquareCredential({ ...config, applicationId: 'sandbox-sq0idb-other' }, workspaceId, stored)).toThrow();
  });

  it('exchanges and refreshes tokens on the fixed Sandbox host', async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json(token))
      .mockResolvedValueOnce(Response.json({ ...token, access_token: 'new-access' }))
      .mockResolvedValueOnce(Response.json({ errors: [{ code: 'INVALID_GRANT' }] }, { status: 400 }));
    await expect(exchangeSquareCode(config, 'fixture-code', request)).resolves.toEqual(credential);
    expect(request.mock.calls[0][0]).toBe('https://connect.squareupsandbox.com/oauth2/token');
    expect(request.mock.calls[0][1]).toMatchObject({ method: 'POST', redirect: 'error', cache: 'no-store' });
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
      client_id: config.applicationId, client_secret: config.applicationSecret,
      grant_type: 'authorization_code', code: 'fixture-code', redirect_uri: config.origin + squareCallbackPath,
    });
    await expect(refreshSquareToken(config, credential.refreshToken, request)).resolves.toMatchObject({ accessToken: 'new-access' });
    expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({ grant_type: 'refresh_token', refresh_token: credential.refreshToken });
    await expect(refreshSquareToken(config, credential.refreshToken, request)).rejects.toMatchObject({ status: 401 });
  });

  it('checks the token merchant and permits only active USD card locations', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ merchant: { id: credential.merchantId, status: 'ACTIVE', business_name: 'Fixture company' } }))
      .mockResolvedValueOnce(Response.json({ locations: [
        location, { ...location, id: 'inactive', status: 'INACTIVE' }, { ...location, id: 'other', merchant_id: 'other-merchant' },
        { ...location, id: 'canada', currency: 'CAD' }, { ...location, id: 'no-card', capabilities: [] },
      ] }))
      .mockResolvedValueOnce(Response.json({ location }))
      .mockResolvedValueOnce(Response.json({ location: { ...location, merchant_id: 'other-merchant' } }));
    await expect(readSquareMerchant(config, credential, request)).resolves.toBe('Fixture company');
    await expect(listSquareLocations(config, credential, request)).resolves.toEqual([{ id: location.id, label: location.name }]);
    await expect(readSquareLocation(config, credential, location.id, request)).resolves.toBe(location.name);
    await expect(readSquareLocation(config, credential, location.id, request)).rejects.toMatchObject({ status: 422 });
    await expect(readSquareLocation(config, credential, '../merchants/me', request)).rejects.toThrow();
    expect(request.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
      '/v2/merchants/me', '/v2/locations', '/v2/locations/ABC123', '/v2/locations/ABC123',
    ]);
    expect(request.mock.calls.every(([, options]) => !options.method &&
      options.headers.Authorization === 'Bearer fixture-access')).toBe(true);
  });
});

describe('Square checkout release scope', () => {
  const productionEnv = {
    ...env, NODE_ENV: 'production', SQUARE_ENVIRONMENT: 'production', SQUARE_CHECKOUT_ENABLED: 'true',
    SQUARE_PRODUCTION_APPLICATION_ID: 'sq0idp-production', SQUARE_PRODUCTION_APPLICATION_SECRET: 'production-secret',
  };

  it('allows global production checkout without a workspace pilot and keeps deposits independently gated', () => {
    expect(squareCheckoutEnabled(productionEnv)).toBe(true);
    expect(squareCheckoutAllowedForWorkspace(productionEnv, workspaceId)).toBe(true);
    expect(squareCheckoutAllowedForWorkspace(productionEnv, otherWorkspace)).toBe(true);
    expect(squareEstimateDepositEnabled(productionEnv)).toBe(false);
    expect(squareEstimateDepositEnabled({ ...productionEnv, SQUARE_ESTIMATE_DEPOSIT_ENABLED: 'true' })).toBe(true);
  });

  it('preserves an optional single-workspace rollout restriction', () => {
    const scoped = { ...productionEnv, SQUARE_CHECKOUT_TEST_WORKSPACE_ID: workspaceId };
    expect(squareCheckoutAllowedForWorkspace(scoped, workspaceId)).toBe(true);
    expect(squareCheckoutAllowedForWorkspace(scoped, otherWorkspace)).toBe(false);
  });

  it.each(['*', 'invalid', ' '])('rejects an invalid workspace restriction instead of enabling global checkout: %s', scope => {
    const scoped = { ...productionEnv, SQUARE_CHECKOUT_TEST_WORKSPACE_ID: scope };
    expect(squareCheckoutEnabled(scoped)).toBe(false);
    expect(squareCheckoutAllowedForWorkspace(scoped, workspaceId)).toBe(false);
  });

  it('still requires explicit provider and checkout opt-ins for global availability', () => {
    expect(squareCheckoutEnabled({ ...productionEnv, SQUARE_ENABLED: 'false' })).toBe(false);
    expect(squareCheckoutEnabled({ ...productionEnv, SQUARE_CHECKOUT_ENABLED: 'false' })).toBe(false);
  });
});

describe('Square hosted invoice publishing', () => {
  const expected = { id: 'inv:square-fixture', orderId: 'order-1', locationId: location.id, version: 0, amount: 1099 };
  const publicUrl = 'https://squareupsandbox.com/pay-invoice/fixture';
  const published = {
    id: expected.id, location_id: expected.locationId, order_id: expected.orderId, version: 1,
    status: 'UNPAID', public_url: publicUrl, payment_requests: [{ computed_amount_money: { amount: 1099, currency: 'USD' } }],
  };

  it('retrieves the payment link when the completed publish response omits it', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ invoice: { ...published, public_url: undefined } }))
      .mockResolvedValueOnce(Response.json({ invoice: published }));
    await expect(publishSquareInvoice(config, credential, 'same-key', expected, request)).resolves.toBe(publicUrl);
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ version: 0, idempotency_key: 'same-key' });
    expect(new URL(request.mock.calls[1][0]).pathname).toBe('/v2/invoices/inv%3Asquare-fixture');
    expect(request.mock.calls[1][1].method).toBeUndefined();
  });

  it.each([
    { public_url: 'https://squareup.com/pay-invoice/fixture' },
    { public_url: 'https://squareupsandbox.com.evil.test/pay-invoice/fixture' },
    { status: 'PAID' },
    { order_id: 'order-2' },
    { payment_requests: [{ computed_amount_money: { amount: 1098, currency: 'USD' } }] },
    { payment_requests: [{ computed_amount_money: { amount: 1099, currency: 'CAD' } }] },
  ])('rejects a mismatched Square invoice or URL', async override => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ invoice: { ...published, ...override } }));
    await expect(publishSquareInvoice(config, credential, 'key', expected, request)).rejects.toThrow();
  });

  describe('Square production link creation', () => {
    const productionEnv = { ...env, SQUARE_ENVIRONMENT: 'production',
      SQUARE_PRODUCTION_APPLICATION_ID: 'sq0idp-production', SQUARE_PRODUCTION_APPLICATION_SECRET: 'production-secret' };
    const production = squareConfig(productionEnv)!;
    const expected = { id: 'invoice-1', orderId: 'order-1', locationId: location.id, version: 0, amount: 1099 };
    const published = { id: expected.id, order_id: expected.orderId, location_id: expected.locationId, version: 1,
      status: 'UNPAID', public_url: 'https://squareup.com/pay-invoice/fixture',
      payment_requests: [{ computed_amount_money: { amount: expected.amount, currency: 'USD' } }] };

    it('uses separate credentials and endpoints for production', async () => {
      expect(squareConfig({ ...productionEnv, SQUARE_PRODUCTION_APPLICATION_ID: env.SQUARE_SANDBOX_APPLICATION_ID })).toBeNull();
      expect(squareConfig({ ...productionEnv, SQUARE_ENVIRONMENT: 'invalid' })).toBeNull();
      expect(new URL(newSquareAttempt(production, workspaceId, 'session', null).url).origin).toBe('https://connect.squareup.com');
      expect(() => openSquareCredential(production, workspaceId, sealSquareCredential(config, workspaceId, credential))).toThrow();
      const request = vi.fn().mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(Response.json({ invoice: published }));
      await exchangeSquareCode(production, 'fixture-code', request);
      await expect(publishSquareInvoice(production, credential, 'key', expected, request)).resolves.toBe(published.public_url);
      expect(request.mock.calls.map(([url]) => new URL(url).origin)).toEqual([
        'https://connect.squareup.com', 'https://connect.squareup.com',
      ]);
    });

    it('rejects a Sandbox link returned in production', async () => {
      const request = vi.fn().mockResolvedValue(Response.json({
        invoice: { ...published, public_url: 'https://squareupsandbox.com/pay-invoice/fixture' },
      }));
      await expect(publishSquareInvoice(production, credential, 'key', expected, request)).rejects.toThrow();
    });

    it('rejects a published invoice accompanied by provider errors', async () => {
      const request = vi.fn().mockResolvedValue(Response.json({ invoice: published, errors: [{ code: 'UNEXPECTED_ERROR' }] }));
      await expect(publishSquareInvoice(production, credential, 'key', expected, request)).rejects.toThrow();
    });
  });

  it('requires checkout scopes issued to the configured merchant and app', async () => {
    const attempt = newSquareAttempt(config, workspaceId, 'fixture-session', null, true);
    const scopes = new URL(attempt.url).searchParams.get('scope')!.split(' ');
    expect(scopes).toEqual(['MERCHANT_PROFILE_READ', 'CUSTOMERS_WRITE', 'ORDERS_WRITE', 'INVOICES_WRITE', 'INVOICES_READ']);
    const status = { client_id: config.applicationId, merchant_id: credential.merchantId };
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ ...status, scopes }))
      .mockResolvedValueOnce(Response.json({ ...status, scopes: ['MERCHANT_PROFILE_READ'] }))
      .mockResolvedValueOnce(Response.json({ ...status, merchant_id: 'other-merchant', scopes }));
    await expect(verifySquareCheckoutScopes(config, credential, request)).resolves.toBeUndefined();
    await expect(verifySquareCheckoutScopes(config, credential, request)).rejects.toMatchObject({ status: 403 });
    await expect(verifySquareCheckoutScopes(config, credential, request)).rejects.toMatchObject({ status: 403 });
  });
});
