import { expect, test } from '@playwright/test';

test.skip(process.env.NEXT_PUBLIC_ANALYTICS_LOCAL_TEST !== '1', 'Requires the isolated analytics test server.');
test.use({ baseURL: 'http://127.0.0.1:3019' });

test('tracks approved events without sending sensitive URLs', async ({ page }) => {
  test.setTimeout(60_000);
  const events: string[] = [];
  const googleRequests: string[] = [];
  await page.route('https://www.googletagmanager.com/gtag/js**', async route => {
    googleRequests.push(`${route.request().url()} ${route.request().headers().referer ?? ''}`);
    await route.fulfill({ contentType: 'application/javascript', body: `
      const layer = window.dataLayer;
      function record(item) {
        if (item[0] === 'event') navigator.sendBeacon('https://www.google-analytics.com/g/collect', JSON.stringify(Array.from(item)));
      }
      layer.forEach(record);
      layer.push = function (...items) {
        items.forEach(record);
        return Array.prototype.push.apply(this, items);
      };
    ` });
  });
  await page.route('https://www.google-analytics.com/g/collect', async route => {
    const request = route.request();
    googleRequests.push(`${request.url()} ${request.headers().referer ?? ''} ${request.postData() ?? ''}`);
    events.push(request.postData() ?? '');
    await route.fulfill({ status: 204 });
  });

  await page.goto('/?token=SYNTHETIC_SECRET');
  await expect.poll(() => events.some(event => event.includes('"page_view"'))).toBe(true);
  await page.getByRole('navigation', { name: 'Account navigation' }).getByRole('link', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/register$/);
  await expect.poll(() => events.some(event => event.includes('"create_account_click"'))).toBe(true);

  let registrationSucceeds = false;
  await page.route('**/api/auth/sign-up/email', route => route.fulfill({ status: registrationSucceeds ? 200 : 400, json: {} }));
  await page.goto('/register?plan=free');
  await page.getByLabel('Your name').fill('Fictional Person');
  await page.getByLabel('Work email').fill('fictional@example.test');
  await page.locator('input[name="password"]').fill('Fictional-password-42!');
  await page.locator('input[name="confirmPassword"]').fill('Fictional-password-42!');
  await page.getByRole('checkbox').check();
  await page.getByRole('form', { name: 'Create account' }).locator('button[type="submit"]').click();
  await expect(page.getByText('We could not create your account.', { exact: false })).toBeVisible();
  expect(events.some(event => event.includes('"sign_up"'))).toBe(false);
  registrationSucceeds = true;
  await page.getByRole('form', { name: 'Create account' }).locator('button[type="submit"]').click();
  await expect.poll(() => events.some(event => event.includes('"sign_up"'))).toBe(true);

  await page.goto('/login?returnTo=SYNTHETIC_SECRET');
  await page.route('**/api/auth/sign-in/email', route => route.fulfill({ status: 200, json: {} }));
  await page.getByLabel('Work email').fill('fictional@example.test');
  await page.locator('input[name="password"]').fill('Fictional-password-42!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect.poll(() => events.some(event => event.includes('"login"'))).toBe(true);

  await page.goto('/?token=SYNTHETIC_SECRET');
  await expect(page.locator('iframe[src="/analytics-frame"]')).toHaveCount(1);
  await expect.poll(() => events.filter(event => event.includes('"page_view"')).length).toBeGreaterThan(2);
  const beforeTransition = googleRequests.length;
  await page.evaluate(() => history.pushState(null, '', '/accept-invitation?token=SYNTHETIC_SECRET'));
  await expect(page.locator('iframe[src="/analytics-frame"]')).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(googleRequests).toHaveLength(beforeTransition);

  const before = googleRequests.length;
  await page.goto('/reset-password?token=SYNTHETIC_SECRET');
  await expect(page.locator('iframe[src="/analytics-frame"]')).toHaveCount(0);
  await page.goto('/f/SYNTHETIC_SECRET');
  await expect(page.locator('iframe[src="/analytics-frame"]')).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(googleRequests).toHaveLength(before);
  expect(googleRequests.join(' ')).not.toContain('SYNTHETIC_SECRET');
  expect(googleRequests.join(' ')).not.toContain('fictional@example.test');
  expect(googleRequests.join(' ')).not.toContain('Fictional-password-42!');
});
