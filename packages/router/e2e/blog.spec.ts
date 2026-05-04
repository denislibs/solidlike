import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); });

test('home renders posts list', async ({ page }) => {
  await expect(page.locator('app-root home-page h1')).toHaveText('Posts');
});

test('clicking a post navigates and shows post content', async ({ page }) => {
  await page.locator('home-page router-link[to="/post/1"] a').click();
  await expect(page).toHaveURL(/\/post\/1$/);
  await expect(page.locator('post-page h1')).toHaveText('First post');
});

test('back button returns to home', async ({ page }) => {
  await page.locator('home-page router-link[to="/post/2"] a').click();
  await expect(page).toHaveURL(/\/post\/2$/);
  await page.goBack();
  await expect(page).toHaveURL(/127\.0\.0\.1.*\/$/);
  await expect(page.locator('home-page h1')).toBeVisible();
});

test('catch-all renders 404', async ({ page }) => {
  await page.goto('/this/does/not/exist');
  await expect(page.locator('not-found-page h1')).toHaveText('404');
});

test('about link active-class applied on /about', async ({ page }) => {
  await page.locator('blog-layout router-link[to="/about"] a').click();
  await expect(page).toHaveURL(/\/about$/);
  const link = page.locator('blog-layout router-link[to="/about"] a');
  await expect(link).toHaveAttribute('class', /active/);
});
