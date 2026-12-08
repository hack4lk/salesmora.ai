import { expect, test, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createDatabase } from '@salesmora/data';

const origin = process.env.SALESMORA_E2E_ORIGIN ?? 'http://127.0.0.1:3002';
const endpoint = '/api/account/feature-guide';
const headers = { Origin: origin };

test.skip(process.env.SALESMORA_E2E_FEATURE_GUIDE !== '1', 'Enable the first-login guide in the E2E server.');

test('opens after setup on a workspace deep link, saves dismissal, and replays with current access', async ({ browser }) => {
  test.setTimeout(150_000);
  const connection = process.env.TEST_DATABASE_URL;
  if (!connection || connection === process.env.DATABASE_URL || !new URL(connection).pathname.endsWith('_test')) {
    throw new Error('Use the isolated test database.');
  }
  const db = createDatabase(connection);
  const owner = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 900 } });
  const field = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 900 } });
  const emails: string[] = [];
  let workspaceId: string | undefined;

  async function signUp(request: APIRequestContext, role: string) {
    const email = `feature-guide-${role}-${randomUUID()}@example.test`;
    emails.push(email);
    const response = await request.post('/api/auth/sign-up/email', {
      headers,
      data: { name: `Guide ${role}`, email, password: 'Fictional-guide-password-42!', termsAccepted: true },
    });
    expect(response.ok()).toBeTruthy();
    const user = await db('users').where({ email }).first('id');
    return user.id as string;
  }

  try {
    const ownerId = await signUp(owner.request, 'owner');
    const page = await owner.newPage();
    const dialog = page.getByRole('dialog', { name: 'Feature guide' });
    await page.goto('/setup');
    await expect(page.getByRole('heading', { name: /business/i }).first()).toBeVisible();
    await expect(dialog).toHaveCount(0);

    const setup = await owner.request.post('/api/workspaces', {
      headers,
      data: {
        business: { businessName: 'Guide Plumbing', businessType: 'plumbing' },
        services: { services: ['repairs'], postalCode: '', serviceRange: '' },
        team: { invitations: [] },
      },
    });
    expect(setup.ok()).toBeTruthy();
    workspaceId = (await setup.json()).workspaceId;

    const leadsPath = `/leads?workspace=${workspaceId}`;
    await page.goto(leadsPath);
    await expect(dialog.getByRole('heading', { name: 'Home' })).toBeVisible({ timeout: 45_000 });
    await expect(dialog.getByRole('img', { name: /Home in the SalesMora/ })).toHaveAttribute('src', '/onboarding/guide/home.png');
    const save = page.waitForResponse(response => response.url().endsWith(endpoint) && response.request().method() === 'PUT');
    await page.keyboard.press('Escape');
    expect((await save).status()).toBe(204);
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(origin + leadsPath);

    const anotherBrowser = await browser.newContext({ baseURL: origin, storageState: await owner.storageState() });
    try {
      const preference = await anotherBrowser.request.get(endpoint);
      expect(await preference.json()).toEqual({ viewerId: ownerId, seen: true });
      const replay = await anotherBrowser.newPage();
      await replay.goto(leadsPath);
      await expect(replay.getByRole('dialog', { name: 'Feature guide' })).toHaveCount(0);
    } finally { await anotherBrowser.close(); }

    const fieldId = await signUp(field.request, 'field');
    await db('workspaceSubscriptions').where({ workspaceId }).update({
      plan: 'premium', intendedPlan: 'premium', status: 'active', paidThrough: new Date(Date.now() + 30 * 86400_000),
    });
    await db('workspaceMemberships').insert({ userId: fieldId, workspaceId, role: 'field' });
    await db('users').where({ id: fieldId }).update({ onboardingStatus: 'complete' });
    await db('workspaceRolePolicies').where({ workspaceId, role: 'field' })
      .whereNotIn('permission', ['home.access', 'estimates.read', 'jobs.read']).delete();
    const fieldPage = await field.newPage();
    await fieldPage.goto(`/home?workspace=${workspaceId}`);
    const fieldGuide = fieldPage.getByRole('dialog', { name: 'Feature guide' });
    await expect(fieldGuide.getByRole('heading', { name: 'Home' })).toBeVisible({ timeout: 45_000 });
    await expect(fieldGuide.getByRole('status')).toHaveText('Slide 1 of 3');
    await fieldGuide.getByRole('button', { name: 'Next' }).click();
    await expect(fieldGuide.getByRole('heading', { name: 'Estimates' })).toBeVisible();

    const wrongAccount = await field.request.put(endpoint, { headers, data: { viewerId: ownerId } });
    expect(wrongAccount.status()).toBe(403);
    const wrongOrigin = await field.request.put(endpoint, { headers: { Origin: 'https://other.example' }, data: { viewerId: fieldId } });
    expect(wrongOrigin.status()).toBe(403);
    expect(await (await field.request.get(endpoint)).json()).toEqual({ viewerId: fieldId, seen: false });

    await fieldGuide.getByRole('button', { name: 'Dismiss guide' }).click();
    await fieldPage.getByRole('button', { name: /Account options/ }).click();
    await fieldPage.getByRole('button', { name: 'Feature guide', exact: true }).click();
    await expect(fieldGuide.getByRole('heading', { name: 'Home' })).toBeVisible();
    await expect(fieldGuide.getByRole('button', { name: 'Back' })).toBeDisabled();
  } finally {
    await Promise.all([owner.close(), field.close()]);
    try {
      await db.transaction(async trx => {
        if (workspaceId) {
          await trx('workspaceSubscriptions').where({ workspaceId }).delete();
          await trx('workspaces').where({ id: workspaceId }).delete();
        }
        await trx('users').whereIn('email', emails).delete();
      });
    } finally {
      await db.destroy();
    }
  }
});
