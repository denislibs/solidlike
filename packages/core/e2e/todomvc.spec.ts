import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); });

test('adds, toggles, removes, filters', async ({ page }) => {
  // Playwright 1.44+ auto-pierces shadow DOM - no >>> needed
  const input = page.locator('todo-app todo-input input');

  await input.fill('learn flint');
  await input.press('Enter');
  await input.fill('write tests');
  await input.press('Enter');
  await expect(page.locator('todo-app todo-list li')).toHaveCount(2);

  // toggle the first item's checkbox
  await page.locator('todo-app todo-list todo-item').first().locator('input[type="checkbox"]').check();
  await page.locator('todo-app todo-filter button', { hasText: 'Active' }).click();
  await expect(page.locator('todo-app todo-list li')).toHaveCount(1);

  await page.locator('todo-app todo-filter button', { hasText: 'Completed' }).click();
  await expect(page.locator('todo-app todo-list li')).toHaveCount(1);

  // clear completed
  await page.locator('todo-app todo-filter button', { hasText: 'All' }).click();
  await page.locator('todo-app').getByText('Clear completed').click();
  await expect(page.locator('todo-app todo-list li')).toHaveCount(1);
});

test('input is auto-focused on load', async ({ page }) => {
  const focused = await page.evaluate(() => {
    let el: Element | null = document.activeElement;
    while (el && (el as HTMLElement).shadowRoot && (el as HTMLElement).shadowRoot!.activeElement) {
      el = (el as HTMLElement).shadowRoot!.activeElement;
    }
    return el?.tagName ?? null;
  });
  expect(focused).toBe('INPUT');
});

test('theme-toggle flips data-theme', async ({ page }) => {
  const app = page.locator('todo-app');
  const toggle = app.locator('theme-toggle button');

  const initial = await app.locator('div[data-theme]').getAttribute('data-theme');
  expect(initial).toBe('light');

  await toggle.click();
  const next = await app.locator('div[data-theme]').getAttribute('data-theme');
  expect(next).toBe('dark');

  await toggle.click();
  const final = await app.locator('div[data-theme]').getAttribute('data-theme');
  expect(final).toBe('light');
});
