import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { permissionIds } from '@salesmora/contracts';
import { createDatabase, createInvoiceDraft, createJob, issueInvoice, readInvoiceIssuanceReview } from '@salesmora/data';
import { constantContactConfig, openConstantContactCredential, sealConstantContactCredential } from '@salesmora/data/integrations/constant-contact';
import { mailchimpConfig } from '@salesmora/data/integrations/mailchimp';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith('_test') || databaseUrl === process.env.DATABASE_URL) {
  throw new Error('Integrations tests require an isolated _test database.');
}
const db = createDatabase(databaseUrl);
const origin = process.env.SALESMORA_E2E_ORIGIN ?? 'http://127.0.0.1:3002';
const headers = { Origin: origin };
const providerEnv = { ...process.env, BETTER_AUTH_URL: origin };
const mailchimpConfigured = !!mailchimpConfig(providerEnv);

async function createAccount(api: APIRequestContext) {
  const email = `integrations-${randomUUID()}@example.test`;
  const response = await api.post('/api/auth/sign-up/email', {
    headers,
    data: { name: 'Fictional integrations user', email, password: 'Fictional-integrations-password-42!', termsAccepted: true },
  });
  expect(response.ok()).toBe(true);
  const user = await db('users').where({ email }).first('id');
  return user.id as string;
}

async function removeWorkspaceFixture(workspaceId: string) {
  await db.transaction(async trx => {
    await trx('workspaceSubscriptions').where({ workspaceId }).delete();
    await trx('workspaces').where({ id: workspaceId }).delete();
  });
}

test.afterAll(async () => { await db.destroy(); });

test('the workspace catalog appears in navigation and denies unauthorized workspace access', async ({ page, request }) => {
  const owner = page.context().request;
  const userIds = [];
  let workspaceId: string | undefined;
  try {
    userIds.push(await createAccount(owner));
    const response = await owner.post('/api/workspaces', {
      headers,
      data: {
        business: { businessName: 'Fictional Integrations Workspace', businessType: 'plumbing' },
        services: { services: ['repairs'], postalCode: '', serviceRange: '' }, team: { invitations: [] },
      },
    });
    expect(response.status()).toBe(201);
    const workspace = (await response.json()).workspaceId as string;
    workspaceId = workspace;
    const href = `/integrations?workspace=${workspace}`;
    const otherUserId = await createAccount(request);
    userIds.push(otherUserId);
    expect((await request.get(href)).status()).toBe(404);
    await db('workspaceMemberships').insert({ workspaceId: workspace, userId: otherUserId, role: 'office' });
    expect((await request.get(href)).status()).toBe(404);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/home?workspace=${workspace}`);
    const link = page.getByRole('link', { name: 'Integrations', exact: true });
    await expect(link).toHaveAttribute('href', href);
    await link.click();
    await expect(page).toHaveURL(href);
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: 'Integrations', exact: true, level: 1 })).toBeVisible();
    const catalog = page.getByRole('list', { name: 'Available integrations' });
    const constantContactReleased = !!constantContactConfig(providerEnv) || process.env.SALESMORA_CONSTANT_CONTACT_TEST === '1';
    const squareReleased = process.env.SQUARE_ENABLED === 'true' || process.env.SALESMORA_SQUARE_TEST === '1';
    const released = Number(process.env.GOOGLE_CALENDAR_ENABLED === 'true') + Number(mailchimpConfigured) + Number(constantContactReleased);
    await expect(catalog.getByText('Coming soon', { exact: true })).toHaveCount(4 - released);
    if (!squareReleased) {
      const squareCard = catalog.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Square', exact: true }) });
      await expect(squareCard.getByText('Not configured', { exact: true })).toBeVisible();
      await squareCard.getByRole('button', { name: 'View details Square' }).click();
      const squareDrawer = page.getByRole('dialog', { name: 'Square', exact: true });
      await expect(squareDrawer.getByText('Square Sandbox is not configured in this environment.')).toBeVisible();
      await expect(squareDrawer.getByRole('button', { name: 'Connect Square' })).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
    await page.getByRole('button', { name: 'View details Constant Contact', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Constant Contact', exact: true });
    await expect(drawer.getByText(constantContactReleased ? 'Available on paid plans' : 'Coming soon', { exact: true })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Connect Constant Contact' })).toHaveCount(0);
    if (!constantContactReleased) await expect(drawer.getByRole('link', { name: 'Upgrade to enable integrations' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    if (process.env.SLACK_INTEGRATION_ENABLED !== 'true') {
      const slackCard = catalog.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Slack', exact: true }) });
      await expect(slackCard.getByText('Not configured', { exact: true })).toBeVisible();
      await page.goto(href + '&integration=slack');
      const slackDrawer = page.getByRole('dialog', { name: 'Slack', exact: true });
      await expect(slackDrawer.getByText('Not configured', { exact: true })).toBeVisible();
      await expect(slackDrawer.getByText('Slack is unavailable in this environment.', { exact: false })).toBeVisible();
      const switches = slackDrawer.getByRole('switch');
      await expect(switches).toHaveCount(6);
      for (const toggle of await switches.all()) await expect(toggle).toBeDisabled();
      await expect(slackDrawer.getByRole('switch', { name: 'New captured lead' })).toBeChecked();
      await expect(slackDrawer.getByRole('switch', { name: 'Last-minute visit change' })).not.toBeChecked();
      await page.keyboard.press('Escape');
    }

    for (const [provider, name] of [
      ['google-calendar', 'Google Calendar'],
      ['quickbooks', 'QuickBooks Online'],
    ]) {
      await page.goto(`${href}&integration=${provider}`);
      await expect(page.getByRole('dialog', { name, exact: true })).toBeVisible();
    }
    await page.goto(href);
    await expect(link).toHaveAttribute('aria-current', 'page');

    expect((await owner.get('/integrations?workspace=invalid')).status()).toBe(404);
    expect((await owner.get(`${href}&workspace=${workspace}`)).status()).toBe(404);

    await page.setViewportSize({ width: 320, height: 900 });
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await expect(link).toHaveAttribute('aria-current', 'page');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  } finally {
    if (workspaceId) await removeWorkspaceFixture(workspaceId);
    if (userIds.length) await db('users').whereIn('id', userIds).delete();
  }
});

test('Mailchimp protects OAuth and credential submission with the paid workspace and browser session', async ({ page, request }) => {
  test.skip(!mailchimpConfigured, 'Requires isolated Mailchimp configuration.');
  const owner = page.context().request;
  const userId = await createAccount(owner);
  let workspaceId: string | undefined;
  try {
    const setup = await owner.post('/api/workspaces', { headers, data: {
      business: { businessName: 'Fictional Mailchimp Workspace', businessType: 'plumbing' },
      services: { services: ['repairs'], postalCode: '', serviceRange: '' }, team: { invitations: [] },
    } });
    expect(setup.status()).toBe(201);
    const workspace = (await setup.json()).workspaceId as string;
    workspaceId = workspace;
    const href = `/integrations?workspace=${workspace}`;
    const keyEndpoint = '/api/integrations/mailchimp/api-key';
    const fixtureKey = { workspaceId: workspace, apiKey: 'fictional-us77' };
    expect((await request.post(keyEndpoint, { headers, data: fixtureKey })).status()).toBe(401);
    expect((await owner.post(keyEndpoint, { headers: { Origin: 'https://example.test' }, data: fixtureKey })).status()).toBe(403);
    expect((await owner.post(keyEndpoint, { headers, data: fixtureKey })).status()).toBe(404);
    await page.goto(href);
    const drawer = page.getByRole('dialog', { name: 'Mailchimp', exact: true });
    await page.getByRole('button', { name: 'View details Mailchimp', exact: true }).click();
    await expect(drawer.getByText('Available on paid plans')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Connect Mailchimp' })).toHaveCount(0);
    await db('workspaces').where({ id: workspace }).update({
      planOverride: 'standard', planOverrideEndsAt: new Date(Date.now() + 86_400_000),
      planOverrideReason: 'Fictional Mailchimp consent fixture', planOverrideId: randomUUID(),
    });
    let consent: URL | undefined;
    await page.route('https://login.mailchimp.com/**', async route => {
      consent = new URL(route.request().url());
      const callback = new URL(consent.searchParams.get('redirect_uri')!);
      callback.search = new URLSearchParams({ state: consent.searchParams.get('state')!, error: 'access_denied' }).toString();
      await route.fulfill({ status: 302, headers: { Location: callback.href } });
    });
    await page.reload();
    await page.getByRole('button', { name: 'Enable Mailchimp', exact: true }).click();
    await drawer.getByRole('button', { name: 'Connect Mailchimp', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/integrations\\?.*mailchimp=cancelled.*workspace=${workspace}`));
    await expect(drawer.getByRole('status').filter({ hasText: /cancell?ed/i })).toBeVisible();
    expect(consent?.searchParams.get('response_type')).toBe('code');
    expect(consent?.searchParams.get('state')).toMatch(/^[a-f0-9]{64}$/);
    expect(await db('workspaceMailchimpConnections').where({ workspaceId: workspace })).toHaveLength(0);
    const invalid = await owner.post(keyEndpoint, { headers, data: { workspaceId: workspace, apiKey: 'malformed-fixture' } });
    expect(invalid.status()).toBe(400);
    expect(await invalid.text()).toBe('');
  } finally {
    if (workspaceId) await db('workspaces').where({ id: workspaceId }).delete();
    await db('users').where({ id: userId }).delete();
  }
});

test('Constant Contact connects, tests list access, and saves settings under the paid workspace', async ({ page }) => {
  test.skip(process.env.SALESMORA_CONSTANT_CONTACT_TEST !== '1', 'Requires the isolated Constant Contact fixture.');
  const owner = page.context().request;
  const userId = await createAccount(owner);
  let workspaceId: string | undefined;
  try {
    const setup = await owner.post('/api/workspaces', { headers, data: {
      business: { businessName: 'Fictional Constant Contact Workspace', businessType: 'plumbing' },
      services: { services: ['repairs'], postalCode: '', serviceRange: '' }, team: { invitations: [] },
    } });
    expect(setup.status()).toBe(201);
    const workspace = (await setup.json()).workspaceId as string;
    workspaceId = workspace;
    const href = `/integrations?workspace=${workspace}`;
    const connection = () => db('workspaceConstantContactConnections').where({ workspaceId: workspace });
    const drawer = page.getByRole('dialog', { name: 'Constant Contact', exact: true });
    await page.goto(href);
    await page.getByRole('button', { name: 'View details Constant Contact', exact: true }).click();
    await expect(drawer.getByText('Available on paid plans')).toBeVisible();
    if (process.env.SALESMORA_BILLING_TEST === '1') await expect(drawer.getByRole('link', { name: 'Upgrade to enable integrations' })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Connect Constant Contact' })).toHaveCount(0);
    await db('workspaces').where({ id: workspace }).update({ planOverride: 'standard', planOverrideEndsAt: new Date(Date.now() + 86_400_000),
      planOverrideReason: 'Fictional Constant Contact OAuth fixture', planOverrideId: randomUUID() });
    let consent: URL | undefined;
    let approve = false;
    await page.route('https://authz.constantcontact.com/**', async route => {
      consent = new URL(route.request().url());
      const callback = new URL(consent.searchParams.get('redirect_uri')!);
      callback.searchParams.set('state', consent.searchParams.get('state')!);
      if (approve) callback.searchParams.set('code', 'fixture-code');
      else callback.searchParams.set('error', 'access_denied');
      await route.fulfill({ status: 302, headers: { Location: callback.href } });
    });
    await page.reload();
    await page.getByRole('button', { name: 'Set up Constant Contact', exact: true }).click();
    await drawer.getByRole('button', { name: 'Connect Constant Contact', exact: true }).click();
    await expect(drawer.getByRole('status').filter({ hasText: /cancell?ed/i })).toBeVisible();
    expect(consent?.searchParams.get('scope')).toBe('contact_data offline_access');
    expect(await connection()).toHaveLength(0);
    approve = true;
    await drawer.getByRole('button', { name: 'Connect Constant Contact', exact: true }).click();
    const list = drawer.getByRole('combobox', { name: 'Constant Contact list' });
    const listId = 'cbd92927-2633-4162-9cfa-c92d280c7aa4';
    await list.selectOption(listId);
    await drawer.getByRole('button', { name: 'Test connection' }).click();
    await expect(drawer.getByText('Connection test passed.')).toBeVisible();
    expect((await connection().first()).listId).toBeNull();
    await drawer.getByRole('combobox', { name: 'Add customers when' }).selectOption('first-job-created');
    await drawer.getByRole('button', { name: 'Save settings' }).click();
    await expect(drawer.getByText('Setup saved', { exact: true })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Enable integration' })).toHaveCount(0);
    expect(await connection().first()).toMatchObject({ listId, listName: 'Fictional Constant Contact list', trigger: 'first-job-created' });

    const config = { origin, clientId: 'constant-contact-fixture', clientSecret: 'fixture-secret', key: Buffer.alloc(32, 5) };
    const saved = await connection().first('credential');
    const credential = openConstantContactCredential(config, workspace, saved.credential);
    await connection().update({ credential: sealConstantContactCredential(config, workspace, { ...credential, expiresAt: 1 }) });
    const reads = await Promise.all([owner.get(href), owner.get(href)]);
    for (const read of reads) expect(await read.text()).toContain('Setup saved');
    const refreshed = await connection().first('credential');
    expect(openConstantContactCredential(config, workspace, refreshed.credential).refreshToken).toBe('fixture-refresh-2');
  } finally {
    if (workspaceId) await removeWorkspaceFixture(workspaceId);
    await db('users').where({ id: userId }).delete();
  }
});

test('Square connects and saves an eligible location without enabling payments', async ({ page }) => {
  test.skip(process.env.SALESMORA_SQUARE_TEST !== '1', 'Requires the isolated Square fixture.');
  const owner = page.context().request;
  const userId = await createAccount(owner);
  let workspaceId: string | undefined;
  try {
    const setup = await owner.post('/api/workspaces', { headers, data: {
      business: { businessName: 'Fictional Square Workspace', businessType: 'plumbing' },
      services: { services: ['repairs'], postalCode: '', serviceRange: '' }, team: { invitations: [] },
    } });
    expect(setup.status()).toBe(201);
    const workspace = (await setup.json()).workspaceId as string;
    workspaceId = workspace;
    const href = `/integrations?workspace=${workspace}`;
    const connection = () => db('workspaceSquareConnections').where({ workspaceId: workspace });
    const drawer = page.getByRole('dialog', { name: 'Square', exact: true });
    await page.goto(href);
    await page.getByRole('button', { name: 'View details Square', exact: true }).click();
    await expect(drawer.getByText('Available on paid plans')).toBeVisible();
    if (process.env.SALESMORA_BILLING_TEST === '1') await expect(drawer.getByRole('link', { name: 'Upgrade to enable integrations' })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Connect Square' })).toHaveCount(0);

    await db('workspaces').where({ id: workspace }).update({
      planOverride: 'standard', planOverrideEndsAt: new Date(Date.now() + 86_400_000),
      planOverrideReason: 'Fictional Square OAuth fixture', planOverrideId: randomUUID(),
    });
    let consent: URL | undefined;
    let result = 'denied';
    await page.route('https://connect.squareupsandbox.com/oauth2/authorize?*', async route => {
      consent = new URL(route.request().url());
      const callback = new URL(consent.searchParams.get('redirect_uri')!);
      callback.searchParams.set('state', result === 'mismatch' ? 'wrong-state' : consent.searchParams.get('state')!);
      if (result === 'denied') callback.searchParams.set('error', 'access_denied');
      else callback.searchParams.set('code', 'fixture-code');
      await route.fulfill({ status: 302, headers: { Location: callback.href } });
    });
    await page.reload();
    await page.getByRole('button', { name: 'Set up Square', exact: true }).click();
    await drawer.getByRole('button', { name: 'Connect Square', exact: true }).click();
    await expect(drawer.getByText('Authorization was canceled.', { exact: false })).toBeVisible();
    expect(consent?.searchParams.get('scope')).toBe('MERCHANT_PROFILE_READ');
    expect(consent?.searchParams.get('redirect_uri')).toBe(origin + '/api/integrations/square/oauth/callback');
    expect(await connection()).toHaveLength(0);

    result = 'mismatch';
    await drawer.getByRole('button', { name: 'Connect Square', exact: true }).click();
    await expect(drawer.getByText('The request could not be completed.', { exact: false })).toBeVisible();
    expect(await connection()).toHaveLength(0);

    result = 'approved';
    await drawer.getByRole('button', { name: 'Connect Square', exact: true }).click();
    await expect(drawer.getByText('Fictional Square merchant')).toBeVisible();
    const location = drawer.getByRole('combobox', { name: 'Square location' });
    await location.selectOption('fixture-location');
    await expect(location.getByRole('option', { name: 'Ineligible location' })).toHaveCount(0);
    await drawer.getByRole('button', { name: 'Test connection' }).click();
    await expect(drawer.getByText('Connection test passed.')).toBeVisible();
    expect((await connection().first()).locationId).toBeNull();
    await drawer.getByRole('button', { name: 'Save settings' }).click();
    await expect(drawer.getByText('Setup saved', { exact: true })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Enable integration' })).toHaveCount(0);
    expect(await connection().first()).toMatchObject({
      merchantId: 'fixture-merchant', locationId: 'fixture-location', locationName: 'Fictional Square location',
    });
    await page.goto(href + '&integration=square');
    await expect(drawer.getByRole('combobox', { name: 'Square location' })).toHaveValue('fixture-location');
  } finally {
    if (workspaceId) await removeWorkspaceFixture(workspaceId);
    await db('users').where({ id: userId }).delete();
  }
});

test('Google Calendar protects consent and visit export with current workspace access', async ({ page, request }) => {
  test.skip(process.env.GOOGLE_CALENDAR_ENABLED !== 'true', 'Requires the Google Calendar test application configuration.');
  const owner = page.context().request;
  const userId = await createAccount(owner);
  let workspaceId: string | undefined;
  try {
    const response = await owner.post('/api/workspaces', { headers, data: {
      business: { businessName: 'Fictional Google Calendar Workspace', businessType: 'plumbing' },
      services: { services: ['repairs'], postalCode: '', serviceRange: '' }, team: { invitations: [] },
    } });
    expect(response.status()).toBe(201);
    const workspace = (await response.json()).workspaceId as string;
    workspaceId = workspace;
    const href = `/integrations?workspace=${workspace}`;
    await page.goto(href);
    await page.getByRole('button', { name: 'View details Google Calendar', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Google Calendar', exact: true });
    await expect(drawer.getByText('Available on paid plans')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Connect Google', exact: true })).toHaveCount(0);
    await db('workspaces').where({ id: workspace }).update({
      planOverride: 'standard', planOverrideEndsAt: new Date(Date.now() + 86_400_000),
      planOverrideReason: 'Fictional Google consent fixture', planOverrideId: randomUUID(),
    });
    let consent: URL | undefined;
    await page.route('https://accounts.google.com/**', async route => {
      consent = new URL(route.request().url());
      const callback = new URL(consent.searchParams.get('redirect_uri')!);
      callback.search = new URLSearchParams({ state: consent.searchParams.get('state')!, error: 'access_denied' }).toString();
      await route.fulfill({ status: 302, headers: { Location: callback.href } });
    });
    await page.reload();
    await page.getByRole('button', { name: 'Enable Google Calendar', exact: true }).click();
    await drawer.getByRole('button', { name: 'Connect Google', exact: true }).click();
    await expect(page).toHaveURL(`${href}&integration=google-calendar&google=cancelled`);
    await expect(drawer.getByRole('status').filter({ hasText: /cancell?ed/i })).toBeVisible();
    expect(consent?.searchParams.get('code_challenge_method')).toBe('S256');
    expect(await db('workspaceGoogleCalendars').where({ workspaceId: workspace })).toHaveLength(0);
    const callback = `/api/integrations/google-calendar/oauth/callback?state=${consent?.searchParams.get('state')}&code=fictional`;
    expect((await owner.get(callback, { maxRedirects: 0 })).headers().location).toContain('google=failed');

    const customer = await owner.post('/api/customers', { headers, data: {
      workspaceId: workspace, submissionId: randomUUID(), values: { name: 'Fictional Calendar Customer', type: 'person', companyName: '', email: '', phone: '', location: '', internalNotes: '', ownerId: '' },
    } });
    expect(customer.status()).toBe(201);
    const { customerId } = await customer.json();
    const { jobId } = await createJob(db, { workspaceId: workspace, userId }, permissionIds, {
      workspaceId: workspace, submissionId: randomUUID(), customerId, title: 'Fictional scheduled visit', postalCode: '10001',
      primaryOwnerId: userId, scheduledDate: '2026-12-15', arrivalWindow: '09:00-11:00',
    });
    const { visitId } = await db('calendarVisitRecords').where({ workspaceId: workspace, jobId }).whereNull('endedAt').first('visitId');
    const visitPath = `/api/calendar/${visitId}`;
    const { revision } = await (await owner.get(`${visitPath}?workspace=${workspace}`)).json();
    const connectionRevision = randomUUID();
    await db('workspaceGoogleCalendars').insert({
      workspaceId: workspace, revision: connectionRevision, enabled: true,
      credential: 'invalid-fixture-must-not-be-used', calendarId: 'fictional-destination', calendarName: 'Fictional Calendar',
    });
    const endpoint = `${visitPath}/google-calendar`;
    const data = { workspaceId: workspace, revision, connectionRevision };
    expect((await request.post(endpoint, { headers, data })).status()).toBe(401);
    expect((await owner.post(endpoint, { headers: { Origin: 'https://example.test' }, data })).status()).toBe(403);
    expect((await owner.post(endpoint, { headers, data: { ...data, connectionRevision: randomUUID() } })).status()).toBe(409);
    await db('workspaces').where({ id: workspace }).update({ planOverride: null, planOverrideEndsAt: null, planOverrideReason: null, planOverrideId: null });
    expect((await owner.post(endpoint, { headers, data })).status()).toBe(404);
  } finally {
    if (workspaceId) await db('workspaces').where({ id: workspaceId }).delete();
    await db('users').where({ id: userId }).delete();
  }
});


test('an eligible paid workspace enables QuickBooks, reviews an issued invoice, and downloads a CSV', async ({ page, request }, testInfo) => {
  test.skip(process.env.QUICKBOOKS_EXPORT_ENABLED !== 'true', 'Requires the local QuickBooks pilot ceiling.');
  const owner = page.context().request;
  const userId = await createAccount(owner);
  const otherUserId = await createAccount(request);
  let workspaceId: string | undefined;
  try {
    const response = await owner.post('/api/workspaces', {
      headers, data: { business: { businessName: 'Fictional QuickBooks Workspace', businessType: 'plumbing' },
        services: { services: ['repairs'], postalCode: '', serviceRange: '' }, team: { invitations: [] } },
    });
    expect(response.status()).toBe(201);
    const workspace = (await response.json()).workspaceId as string;
    workspaceId = workspace;
    const identity = { workspaceId: workspace, userId };
    await db('workspaceMemberships').insert({ workspaceId: workspace, userId: otherUserId, role: 'office' });
    await db.withSchema('admin').table('featureFlags').where({ id: 'integrations.quickbooks.enabled' }).update({ enabled: true });
    await page.goto(`/integrations?workspace=${workspace}`);
    await page.getByRole('button', { name: 'View details QuickBooks Online', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'QuickBooks Online', exact: true });
    await expect(drawer.getByRole('button', { name: 'Enable integration' })).toHaveCount(0);
    const override = {
      planOverride: 'standard', planOverrideEndsAt: new Date(Date.now() + 86_400_000),
      planOverrideReason: 'Fictional paid onboarding fixture', planOverrideId: randomUUID(),
    };
    await db('workspaces').where({ id: workspace }).update(override);
    await page.reload();
    await page.getByRole('button', { name: 'Enable QuickBooks Online', exact: true }).click();
    await drawer.getByRole('checkbox').check();
    await drawer.getByRole('button', { name: 'Enable integration' }).click();
    await expect(drawer.getByText('Enabled', { exact: true })).toBeVisible();

    const customerId = randomUUID();
    await db('customers').insert({ workspaceId: workspace, id: customerId, name: 'Harbor Customer', type: 'person',
      companyName: '', email: 'customer@example.test', phone: '', location: '', internalNotes: '' });
    await db('workspaceEstimateSettings').insert({ workspaceId: workspace, businessName: 'Fixture Plumbing',
      address: '123 Main Street', phone: '555-0100', replyToEmail: 'office@example.test', requireServiceAddress: false,
    }).onConflict('workspaceId').merge();
    const draft = await createInvoiceDraft(db, identity, permissionIds, {
      workspaceId: workspace, customerId, parentType: 'customer', parentId: customerId, submissionId: randomUUID(),
      values: {
        details: { name: 'Service invoice', recipientName: 'Harbor Customer', recipientEmail: 'customer@example.test', serviceAddress: '', ownerId: userId },
        items: [
          { description: 'Diagnosis', quantity: '1', unitPrice: '10.50', taxable: false, included: false },
          { description: 'Repair', quantity: '2', unitPrice: '20.00', taxable: false, included: false },
        ],
        totals: { discount: { type: 'none' }, taxRate: '0' },
        terms: { message: '', paymentTerms: '', termsNote: '', issueDate: '', dueDate: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10) },
        scope: '', internalNotes: '', paymentLink: '',
      },
    });
    const query = { workspaceId: workspace, invoiceId: draft.id };
    const review = await readInvoiceIssuanceReview(db, identity, permissionIds, query);
    const issued = await issueInvoice(db, identity, permissionIds, { ...query, expectedVersion: review.version, reviewHash: review.reviewHash, submissionId: randomUUID() });
    const endpoint = `/api/invoices/${draft.id}/quickbooks?workspace=${workspace}`;
    const input = { snapshotHash: issued.snapshotHash, allowRepeat: false };
    const download = (api: APIRequestContext, allowRepeat = false) => api.post(endpoint, { headers, data: { ...input, allowRepeat } });
    expect((await download(request)).status()).toBe(404);
    expect((await owner.post(endpoint, { headers: { Origin: 'https://example.test' }, data: input })).status()).toBe(403);

    await page.goto(`/invoices/${draft.id}/review?workspace=${workspace}`);
    await page.getByRole('button', { name: 'Export to QuickBooks' }).click();
    const confirmation = page.getByRole('alertdialog', { name: 'Export this invoice to QuickBooks?' });
    await expect(confirmation).toBeVisible();
    const downloadEvent = page.waitForEvent('download');
    await confirmation.getByRole('button', { name: 'Download CSV' }).click();
    const csvDownload = await downloadEvent;
    expect(csvDownload.suggestedFilename()).toBe(`quickbooks-${issued.number}.csv`);
    const csvPath = testInfo.outputPath(csvDownload.suggestedFilename());
    await csvDownload.saveAs(csvPath);
    const csv = await readFile(csvPath, 'utf8');
    expect(csv.split('\r\n')[0]).toBe('"*InvoiceNo","*Customer","*InvoiceDate","*DueDate","*ItemAmount","Taxable"');
    expect(csv.split('\r\n').filter(Boolean)).toHaveLength(3);
    expect(csv).toContain('"Harbor Customer"');
    expect(csv).toContain('"10.50","N"\r\n');
    expect(csv).toContain('"40.00","N"\r\n');
    await page.reload();
    await page.getByRole('button', { name: 'Export to QuickBooks' }).click();
    await expect(confirmation.getByText('A CSV was already generated', { exact: false })).toBeVisible();
    await confirmation.getByRole('button', { name: 'Cancel' }).click();
    expect((await download(owner)).status()).toBe(409);
    const repeat = await download(owner, true);
    expect(repeat.status()).toBe(200);
    expect(await repeat.text()).toBe(csv);
    expect(await db('invoiceQuickBooksExports').where({ workspaceId: workspace, invoiceId: draft.id })).toHaveLength(2);

    await db('workspaces').where({ id: workspace }).update({ planOverride: null, planOverrideEndsAt: null, planOverrideReason: null, planOverrideId: null });
    expect((await download(owner, true)).status()).toBe(404);
    await page.goto(`/integrations?workspace=${workspace}`);
    await page.getByRole('button', { name: 'View details QuickBooks Online', exact: true }).click();
    await expect(drawer.getByText('Paused by plan', { exact: true })).toBeVisible();
    await drawer.getByRole('button', { name: 'Disable integration', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Disable integration', exact: true }).click();
    await expect(drawer.getByText('Integration disabled.', { exact: true })).toBeVisible();
    expect(await db('workspaceQuickBooksSettings').where({ workspaceId: workspace }).first('enabled')).toEqual({ enabled: false });
  } finally {
    await db.withSchema('admin').table('featureFlags').where({ id: 'integrations.quickbooks.enabled' }).update({ enabled: false });
    if (workspaceId) await db('workspaces').where({ id: workspaceId }).delete();
    await db('users').whereIn('id', [userId, otherUserId]).delete();
  }
});
