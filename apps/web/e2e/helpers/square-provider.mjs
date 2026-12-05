if (process.env.SALESMORA_TEST_SERVER !== '1' || process.env.SALESMORA_SQUARE_TEST !== '1') {
  throw new Error('Square fixture requires the isolated browser test server.');
}

const host = 'https://connect.squareupsandbox.com';
const merchant = { id: 'fixture-merchant', business_name: 'Fictional Square merchant', status: 'ACTIVE' };
const location = {
  id: 'fixture-location', name: 'Fictional Square location', merchant_id: merchant.id,
  status: 'ACTIVE', currency: 'USD', capabilities: ['CREDIT_CARD_PROCESSING'],
};
const originalFetch = globalThis.fetch;

globalThis.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== host) return originalFetch(input, options);
  const headers = new Headers(options?.headers);
  if (!headers.get('Square-Version')) throw Error('Expected a pinned Square API version.');
  if (url.pathname === '/oauth2/token') {
    const body = JSON.parse(options?.body);
    if (options?.method !== 'POST' || body.client_id !== 'sandbox-sq0idb-fixture' || body.client_secret !== 'fixture-secret' ||
      body.grant_type !== 'authorization_code' || body.code !== 'fixture-code') throw Error('Unexpected Square token request.');
    return Response.json({
      token_type: 'bearer', merchant_id: merchant.id, expires_at: new Date(Date.now() + 3600_000).toISOString(),
      access_token: 'fixture-square-access', refresh_token: 'fixture-square-refresh',
    });
  }
  if (headers.get('Authorization') !== 'Bearer fixture-square-access' || (options?.method && options.method !== 'GET')) {
    throw Error('Expected a read-only Square request.');
  }
  if (url.pathname === '/v2/merchants/me') return Response.json({ merchant });
  if (url.pathname === '/v2/locations') return Response.json({
    locations: [location, { ...location, id: 'fixture-disabled', name: 'Ineligible location', status: 'INACTIVE' }],
  });
  if (url.pathname === '/v2/locations/' + location.id) return Response.json({ location });
  throw Error('Unexpected Square resource.');
};
