import { expect, test } from '@playwright/test';

test('the current article and section follow navigation on desktop and mobile', async ({
  page,
}) => {
  await page.goto('/docs/en/embed/frameworks/');
  const activeArticle = page.locator('.sd-sidebar a[aria-current="page"]');
  await expect(activeArticle).toHaveText('Frameworks and SSR');
  await page.locator('.bl-outline').getByRole('link', { name: 'Vue', exact: true }).click();
  await expect(page.locator('.bl-outline [aria-current="location"]')).toHaveText('Vue');
  await expect(page.locator('h2#vue')).toBeInViewport();

  await page.locator('[data-direction="next"]').click();
  await expect(activeArticle).toHaveText('Themes and render plugins');
  await page.goBack();
  await expect(activeArticle).toHaveText('Frameworks and SSR');
  await expect(page).toHaveURL(/\/frameworks\/?#vue$/);
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileOutline = page.locator('.sd-mobile-toc');
  await mobileOutline.locator('summary').click();
  await mobileOutline.getByRole('link', { name: 'React', exact: true }).click();
  await expect(mobileOutline).not.toHaveAttribute('open');
  await expect(page.locator('h2#react')).toBeInViewport();
  await expect(mobileOutline.locator('[aria-current="location"]')).toHaveText('React');
});

test('the handbook and playground share copyable, localized HTML', async ({
  page,
  context,
  browserName,
}) => {
  if (browserName === 'chromium') {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  }
  await page.goto('/ja/');
  const example = page.locator('.embed-example');
  const code = example.locator('code');
  const snippet = await code.innerText();
  expect(snippet).toContain('</script>\n\n<blua-comments');
  expect(snippet).toContain('locale="ja"');
  await example.getByRole('button').click();
  await expect(example.getByRole('status')).toHaveText('コピーしました');
  if (browserName === 'chromium') {
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(snippet);
  }

  await page.goto('/en/playground/');
  await page.getByRole('radio', { name: 'Dark', exact: true }).check();
  await expect(code).toContainText('locale="en" theme="dark"');
  await expect(page.locator('blua-comments')).toHaveAttribute('theme', 'dark');
});

test('typing and moving the search selection keep the input in place', async ({ page }) => {
  await page.goto('/docs/en/', { waitUntil: 'networkidle' });
  const trigger = page.locator('.sd-search-trigger');
  await trigger.focus();
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByRole('combobox');
  await expect(input).toBeFocused();
  const initialTop = await input.evaluate((el) => el.getBoundingClientRect().top);
  await input.fill('Docker');
  const results = page.getByRole('option');
  await expect(results.nth(1)).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(results.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(input).toHaveAttribute(
    'aria-activedescendant',
    await results.nth(1).evaluate((el) => el.id),
  );
  const count = await results.count();
  for (let index = 2; index < count; index++) await page.keyboard.press('ArrowDown');
  await expect(results.last()).toHaveAttribute('aria-selected', 'true');
  await expect(results.last()).toBeInViewport({ ratio: 0.99 });
  expect(await input.evaluate((el) => el.getBoundingClientRect().top)).toBeCloseTo(initialTop);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});
