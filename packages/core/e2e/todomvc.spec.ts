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
