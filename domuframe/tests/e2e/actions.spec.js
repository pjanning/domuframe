// Action buttons in the browser (mock data source, fixture profile "aktion").
import { test, expect } from '@playwright/test';

test('toggle shows the state reported by Home Assistant', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 960 });
  await page.goto('/display/aktion');
  const toggle = page.locator('[data-act=action][data-v=test]');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveClass(/ok/);
  // The pressed state comes from the next refresh, after HA reported "on".
  await expect(page.locator('[data-act=action][data-v=test]')).toHaveAttribute('aria-pressed', 'true', { timeout: 8000 });
});

test('confirmation dialog: cancel does nothing, run executes', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 960 });
  await page.goto('/display/aktion');
  /** @type {string[]} */
  const posts = [];
  page.on('request', (r) => { if (r.method() === 'POST') posts.push(new URL(r.url()).pathname); });
  await page.click('[data-act=action][data-v=night]');
  await expect(page.locator('#cf')).toBeVisible();
  await expect(page.locator('#cf-t')).toHaveText('„Gute Nacht“ ausführen?');
  await page.click('[data-act=cf-no].btn');
  await expect(page.locator('#cf')).toBeHidden();
  expect(posts).toEqual(['/api/v1/displays/aktion/actions/night/challenge']);
  await page.click('[data-act=action][data-v=night]');
  await page.click('[data-act=cf-yes]');
  await expect(page.locator('[data-act=action][data-v=night]')).toHaveClass(/ok/);
  expect(posts.filter((p) => p.endsWith('/night'))).toHaveLength(1);
});

test('navigation buttons switch locally without any request', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/display/aktion');
  /** @type {string[]} */
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.click('[data-act=action][data-v=week]');
  await expect(page.locator('body')).toHaveClass(/mode-week/);
  expect(requests).toEqual([]);
});

test('buttons are hidden in standby and meet the touch target size', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 960 });
  await page.goto('/display/aktion');
  const box = await page.locator('[data-act=action][data-v=test]').boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await page.click('[data-act=mode][data-v=standby]');
  await expect(page.locator('[data-act=action][data-v=test]')).toBeHidden();
});
