import { expect, test } from '@playwright/test';

test('search and theme become available with their handlers on a slow first load', async ({
  page,
}) => {
  const scripts = Promise.withResolvers<void>();
  await page.route('**/_app/immutable/**/*.js', async (route) => {
    await scripts.promise;
    await route.continue();
  });
  await page.emulateMedia({ colorScheme: 'light' });
  const toggle = page.locator('.sd-theme-toggle');
  const search = page.locator('.sd-search-trigger');
  try {
    await page.goto('/en/', { waitUntil: 'commit' });
    await expect(page.getByRole('heading', { name: 'Blua handbook' })).toBeVisible();
    await expect(page.locator('.nav-options')).toBeVisible();
    await expect(toggle).toBeHidden();
    await expect(search).toBeHidden();
  } finally {
    scripts.resolve();
  }
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await search.click();
  await expect(page.getByRole('combobox')).toBeFocused();
});

test('the brand, Japanese navigation and tools fit at each layout breakpoint', async ({ page }) => {
  await page.goto('/docs/ja/embed/frameworks/');
  const bar = page.locator('.bl-navbar');
  const groups = [
    bar.locator('.bl-brand'),
    bar.locator('.bl-primary'),
    bar.locator('.bl-nav-tools'),
  ];
  for (const width of [320, 375, 741, 820, 980, 981, 1280]) {
    await page.setViewportSize({ width, height: 840 });
    await expect(async () => {
      const [brand, links, tools] = await Promise.all(groups.map((group) => group.boundingBox()));
      if (!brand || !links || !tools) throw new Error('A navigation group is missing');
      expect(brand.x + brand.width).toBeLessThanOrEqual(links.x);
      expect(links.x + links.width).toBeLessThanOrEqual(tools.x);
      expect(tools.x + tools.width).toBeLessThanOrEqual(width);
      expect(await page.locator('html').evaluate((html) => html.scrollWidth)).toBe(width);
    }).toPass({ timeout: 3000 });
  }
});

test('Escape returns keyboard focus to the language menu button', async ({ page }) => {
  await page.goto('/docs/en/api/');
  const button = page.getByRole('button', { name: 'Languages and navigation' });
  const panel = page.locator('.bl-nav-panel');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(panel).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(button).toBeFocused();
});

test('the footer opens the same section in another language', async ({ page }) => {
  await page.goto('/docs/en/embed/frameworks/?view=code#install-the-sdk');
  await page.locator('.bl-footer a[hreflang="zh-CN"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  const heading = page.getByRole('heading', { name: '安装 SDK' });
  await expect(heading).toBeInViewport();
  const url = new URL(page.url());
  expect(url.pathname).toBe('/docs/embed/frameworks/');
  expect(url.search).toBe('?view=code');
  expect(decodeURIComponent(url.hash.slice(1))).toBe(await heading.getAttribute('id'));
});

test('mobile readers can use the footer return link on long articles', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/docs/en/embed/frameworks/');
  const backToTop = page.locator('.bl-footer .back-top');
  await backToTop.scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(240);
  await backToTop.click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});
