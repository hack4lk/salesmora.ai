import { expect, test } from '@playwright/test';

test.skip(process.env.ANALYTICS_PRODUCTION_TEST !== '1', 'Requires the isolated production build.');

test('enables analytics only on the canonical production origin', async ({ page }) => {
  for (const host of ['salesmora.ai', 'staging.salesmora.ai']) {
    await page.route(`https://${host}/**`, async route => {
      const url = new URL(route.request().url());
      const response = await route.fetch({ url: `http://127.0.0.1:3020${url.pathname}${url.search}` });
      await route.fulfill({ response });
    });
  }
  await page.route('https://www.googletagmanager.com/gtag/js**', route =>
    route.fulfill({ contentType: 'application/javascript', body: 'window.analyticsStubLoaded = true;' }));
  await page.goto('https://salesmora.ai/');
  await expect(page.locator('iframe[src="/analytics-frame"]')).toHaveCount(1);
  await expect.poll(async () => page.frame({ url: /\/analytics-frame$/ })?.evaluate(() =>
    'analyticsStubLoaded' in window) ?? false).toBe(true);

  await page.goto('https://staging.salesmora.ai/');
  await expect(page.locator('iframe[src="/analytics-frame"]')).toHaveCount(0);
});
