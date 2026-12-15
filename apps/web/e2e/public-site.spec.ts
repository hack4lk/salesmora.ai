import { expect, test } from '@playwright/test';
import { homeCtaData } from '../src/features/public-site/home-cta/home-cta.data';
import { homeFaqData } from '../src/features/public-site/home-faq/home-faq.data';
import { homeHeroData } from '../src/features/public-site/home-hero/home-hero.data';
import { homeJourneyData } from '../src/features/public-site/home-journey/home-journey.data';
import { registrationScreenData } from '../src/features/auth/registration-screen/registration-screen.data';

test('public pages expose page-specific search and sharing metadata', async ({ page }) => {
  for (const [path, title, robots] of [
    ['/', 'SalesMora.ai | Your AI Office Teammate', null],
    ['/terms', 'Terms of Service — SalesMora.ai', 'noindex, follow'],
    ['/privacy', 'Privacy Policy — SalesMora.ai', 'noindex, follow'],
    ['/login', 'Sign in — SalesMora.ai', 'noindex, nofollow'],
    ['/register', 'Create your account — SalesMora.ai', 'noindex, nofollow'],
  ] as const) {
    await page.goto(path);
    await expect(page).toHaveTitle(title);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /.+/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://salesmora.ai${path}`);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', title);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', `https://salesmora.ai${path}`);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
    await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Contact & support' })).toHaveAttribute('href', 'mailto:info@karpukcreative.com');
    if (robots) await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', robots);
  }
});

for (const width of [320, 1440]) {
  test(`public pages render and navigate at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    if (width < 1000) await page.getByRole('button', { name: 'Open menu' }).click();
    await expect(page.getByRole('heading', { name: homeHeroData.title, level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: homeHeroData.explore })).toHaveAttribute('href', '/#how-it-works');
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'FAQ' })).toBeVisible();
    await expect(page.locator('main img').first()).toHaveAttribute('src', homeHeroData.image);
    await expect(page.getByRole('group', { name: homeHeroData.previewLabel }).getByText(homeHeroData.previewStatus)).toBeVisible();
    await expect(page.getByRole('region', { name: homeJourneyData.title })).toBeVisible();
    const cta = page.getByRole('region', { name: homeCtaData.title });
    await expect(cta).toHaveCSS('background-color', 'rgb(231, 244, 241)');
    const ctaBounds = await cta.boundingBox();
    if (!ctaBounds) throw new Error('Homepage callout is missing');
    expect(ctaBounds.x).toBe(0);
    expect(ctaBounds.width).toBe(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await page.getByText(homeFaqData.questions[0].question).click();
    await expect(page.getByText(homeFaqData.questions[0].answer)).toBeVisible();
    await page.getByRole('link', { name: 'Terms of Service' }).click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByRole('heading', { name: 'Terms of Service', level: 1 })).toBeVisible();
    await expect(page.getByText('Effective date: December 8, 2026 · Version: 2026-12-08')).toBeVisible();
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('footer').getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('aria-current', 'page');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await page.getByRole('link', { name: 'Privacy Policy' }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', { name: 'Privacy Policy', level: 1 })).toBeVisible();
    await expect(page.getByText('Effective date: December 8, 2026 · Version: 2026-12-08')).toBeVisible();
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('footer').getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('aria-current', 'page');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    if (width < 1000) await page.getByRole('button', { name: 'Open menu' }).click();
    await page.getByRole('link', { name: 'Product' }).click();
    await expect(page).toHaveURL(/\/#product$/);
    await expect(page.locator('#product')).toBeVisible();
  });
}

test('mobile public navigation opens, closes and follows links', async ({ page }) => {
  for (const width of [320, 999]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const button = page.getByRole('button', { name: /^(Open|Close) menu$/ });
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeHidden();
    await button.click();
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
    const accountButton = page.getByRole('navigation', { name: 'Account navigation' }).getByRole('link', { name: 'Create account' });
    await expect(accountButton).toHaveAttribute('href', '/register');
    await expect(accountButton).toHaveClass(/seafoam-action/);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Product' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await button.click();
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'How it works' }).click();
    await expect(page).toHaveURL(/\/#how-it-works$/);
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#how-it-works').getByRole('heading', { level: 2 })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    for (const path of ['/terms', '/login']) {
      await page.goto(path);
      await page.getByRole('button', { name: 'Open menu' }).click();
      const accountNavigation = page.getByRole('navigation', { name: 'Account navigation' });
      await expect(accountNavigation.getByRole('link', { name: 'Sign in' })).toBeVisible();
      await expect(accountNavigation.getByRole('link', { name: 'Create account' })).not.toHaveClass(/seafoam-action/);
    }
    await page.setViewportSize({ width: 1000, height: 900 });
    await expect(page.locator('header button').first()).toHaveAttribute('aria-expanded', 'false');
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole('button', { name: 'Open menu' })).toHaveAttribute('aria-expanded', 'false');
  }
});

test('homepage header sticks only on desktop and leaves section headings visible', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [999, 1000, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const header = page.locator('header').first();
    await page.evaluate(() => window.scrollTo(0, 600));
    const bounds = await header.boundingBox();
    if (!bounds) throw new Error('Homepage header is missing');
    if (width >= 1000) {
      expect(bounds.y).toBeCloseTo(0, 0);
      await expect.poll(() => header.evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe('none');
      await expect(header).toHaveCSS('transition-duration', '0s');
      for (const [label, id] of [['Product', 'product'], ['How it works', 'how-it-works'], ['Plans', 'plans'], ['FAQ', 'faq']]) {
        await header.getByRole('link', { name: label }).click();
        await expect(page).toHaveURL(new RegExp(`/#${id}$`));
        const heading = page.locator(`#${id}`).getByRole('heading', { level: 2 });
        const headingBounds = await heading.boundingBox();
        const headerBounds = await header.boundingBox();
        if (!headingBounds || !headerBounds) throw new Error(`Missing ${id} heading or header`);
        expect(headingBounds.y).toBeGreaterThanOrEqual(headerBounds.y + headerBounds.height);
      }
      await page.evaluate(() => window.scrollTo(0, 5));
      await expect.poll(() => header.evaluate((element) => getComputedStyle(element).boxShadow)).toBe('none');
    } else {
      expect(bounds.y).toBeLessThan(0);
      expect(await header.evaluate((element) => getComputedStyle(element).boxShadow)).toBe('none');
    }
  }
});

test('homepage header shadow animates when motion is enabled', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const header = page.locator('header').first();
  await expect(header).toHaveCSS('transition-property', 'box-shadow');
  await expect(header).toHaveCSS('transition-duration', '0.3s');
});

test('homepage skip link stays above the sticky header and lands below it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await skip.focus();
  const isOnTop = await skip.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2) === element;
  });
  expect(isOnTop).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
  const main = await page.locator('main').boundingBox();
  const header = await page.locator('header').first().boundingBox();
  if (!main || !header) throw new Error('Homepage main or header is missing');
  expect(main.y).toBeGreaterThanOrEqual(header.y + header.height);
});

test('other public page headers remain non-sticky', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/terms');
  await page.evaluate(() => window.scrollTo(0, 600));
  const header = page.locator('header').first();
  const bounds = await header.boundingBox();
  if (!bounds) throw new Error('Public page header is missing');
  expect(bounds.y).toBeLessThan(0);
  expect(await header.evaluate((element) => getComputedStyle(element).boxShadow)).toBe('none');
});

test('homepage leaves room between the workspace preview and journey', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [900, 1200, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const preview = await page.getByRole('group', { name: homeHeroData.previewLabel }).boundingBox();
    const journey = await page.getByRole('region', { name: homeJourneyData.title }).boundingBox();
    expect(preview).not.toBeNull();
    expect(journey).not.toBeNull();
    if (!preview || !journey) throw new Error('Homepage preview or journey is missing');
    expect(journey.y - (preview.y + preview.height)).toBeGreaterThanOrEqual(32);
  }
});

test('registration draft links preserve the unfinished form', async ({ page }) => {
  await page.goto('/register');
  const planContinue = page.getByRole('button', { name: 'Continue with Free' });
  if (await planContinue.isVisible()) await planContinue.click();
  await expect(page.getByText(registrationScreenData.legal.notice)).toBeVisible();
  const name = page.locator('input[name=name]');
  await name.fill('Fictional User');
  for (const [label, path] of [['Terms of Service', '/terms'], ['Privacy Policy', '/privacy']]) {
    const link = page.getByRole('link', { name: `${label} (opens in a new tab)` });
    await expect(link).toHaveAttribute('href', path);
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    const popup = page.waitForEvent('popup');
    await link.click();
    const document = await popup;
    await expect(document).toHaveURL(new RegExp(`${path}$`));
    await expect(document.getByText('Effective date: December 8, 2026 · Version: 2026-12-08')).toBeVisible();
    await document.close();
    await expect(name).toHaveValue('Fictional User');
    await expect(page.getByRole('checkbox')).not.toBeChecked();
  }
});
