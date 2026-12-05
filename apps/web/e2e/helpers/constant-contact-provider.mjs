if (process.env.SALESMORA_TEST_SERVER !== '1' || process.env.SALESMORA_CONSTANT_CONTACT_TEST !== '1') {
  throw new Error('Constant Contact fixture requires the isolated browser test server.');
}

const oauth = 'https://authz.constantcontact.com';
const api = 'https://api.cc.email';
const list = { list_id: 'cbd92927-2633-4162-9cfa-c92d280c7aa4', name: 'Fictional Constant Contact list' };
const originalFetch = globalThis.fetch;
let rotated = false;

globalThis.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin === oauth) {
    const fields = new URLSearchParams(options?.body);
    const credentials = Buffer.from('constant-contact-fixture:fixture-secret').toString('base64');
    if (url.pathname !== '/oauth2/default/v1/token' || options?.method !== 'POST' ||
      new Headers(options.headers).get('Authorization') !== `Basic ${credentials}`) throw Error('Unexpected Constant Contact token request.');
    const grant = fields.get('grant_type');
    if (grant === 'refresh_token') {
      if (rotated || fields.get('refresh_token') !== 'fixture-refresh-1') return Response.json({ error: 'invalid_grant' }, { status: 400 });
      rotated = true;
    } else if (grant !== 'authorization_code' || fields.get('code') !== 'fixture-code') return Response.json({ error: 'invalid_grant' }, { status: 400 });
    return Response.json({ token_type: 'Bearer', scope: 'contact_data offline_access', expires_in: 3600,
      access_token: rotated ? 'fixture-access-2' : 'fixture-access-1', refresh_token: rotated ? 'fixture-refresh-2' : 'fixture-refresh-1' });
  }
  if (url.origin !== api) return originalFetch(input, options);
  const token = new Headers(options?.headers).get('Authorization');
  if (!['Bearer fixture-access-1', 'Bearer fixture-access-2'].includes(token) || (options?.method && options.method !== 'GET')) {
    throw Error('Expected a read-only Constant Contact request.');
  }
  if (url.pathname === '/v3/contact_lists') return Response.json({ lists: [list] });
  if (url.pathname === `/v3/contact_lists/${list.list_id}`) return Response.json(list);
  throw Error('Unexpected Constant Contact resource.');
};
