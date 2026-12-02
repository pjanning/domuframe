// Display E2E tests (emulated Chromium). Server clock is fixed at
// 2026-12-01 17:26 Europe/Berlin via DOMUFRAME_FAKE_NOW (playwright.config.js).
import { test, expect } from '@playwright/test';

const VIEWPORTS = [
  { display: 'flur', width: 600, height: 960 },
  { display: 'flur', width: 1200, height: 1920 },
  { display: 'kueche', width: 1024, height: 600 },
  { display: 'kueche', width: 1280, height: 800 },
];

for (const vp of VIEWPORTS) {
  test(`no horizontal scrollbar in any mode at ${vp.width}x${vp.height} (${vp.display})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    for (const mode of ['month', 'week', 'standby']) {
      await page.goto(`/display/${vp.display}?mode=${mode}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${mode} horizontal overflow`).toBeLessThanOrEqual(0);
      await expect(page.locator(mode === 'standby' ? '.sb-clk' : '#r-header .clk')).toHaveText('17:26');
    }
  });
}

test('primary touch targets are at least 44 CSS px', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 960 });
  await page.goto('/display/flur');
  const sizes = await page.$$eval('.bar .btn, .lgd .lg', (els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height) };
  }));
  expect(sizes.length).toBeGreaterThan(5);
  for (const s of sizes) {
    expect(s.w).toBeGreaterThanOrEqual(44);
    expect(s.h).toBeGreaterThanOrEqual(44);
  }
});

test('mode switches are local (no network) and update pressed state', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 960 });
  await page.goto('/display/flur');
  /** @type {string[]} */
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.click('[data-act=mode][data-v=week]');
  await expect(page.locator('body')).toHaveClass(/mode-week/);
  await expect(page.locator('#r-week')).toBeVisible();
  await expect(page.locator('#r-month')).toBeHidden();
  await expect(page.locator('[data-v=week]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-act=mode][data-v=standby]');
  await expect(page.locator('#sb')).toBeVisible();
  await page.click('#sb');
  await expect(page.locator('body')).toHaveClass(/mode-week/);
  expect(requests).toEqual([]);
});

test('mode switch latency in emulation (indicative only, not a hardware measurement)', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 960 });
  await page.goto('/display/flur');
  const durations = await page.evaluate(async () => {
    const out = [];
    const modes = ['week', 'month'];
    for (let i = 0; i < 20; i += 1) {
      const btn = /** @type {HTMLElement} */ (document.querySelector(`[data-act=mode][data-v=${modes[i % 2]}]`));
      const t0 = performance.now();
      btn.click();
      document.body.getBoundingClientRect(); // force layout
      await new Promise((r) => requestAnimationFrame(() => r(undefined)));
      out.push(performance.now() - t0);
    }
    return out.sort((a, b) => a - b);
  });
  const p95 = durations[Math.ceil(durations.length * 0.95) - 1];
  test.info().annotations.push({ type: 'mode-switch-p95-ms', description: p95.toFixed(1) });
  expect(p95).toBeLessThan(150);
});

test('month navigation keeps its state across refreshes and mode switches', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 960 });
  await page.goto('/display/flur');
  await expect(page.locator('.tt-m')).toHaveText('Dezember 2026');
  await page.click('[data-act=next]');
  await expect(page.locator('.tt-m')).toHaveText('Januar 2027');
  await page.click('[data-act=mode][data-v=week]');
  await page.click('[data-act=mode][data-v=month]');
  await expect(page.locator('.tt-m')).toHaveText('Januar 2027');
  // A regular data refresh must not jump back to today.
  await page.evaluate(() => new Promise((resolve) => window.DF.view.request(resolve)));
  await expect(page.locator('.tt-m')).toHaveText('Januar 2027');
  await page.click('[data-act=today]');
  await expect(page.locator('.tt-m')).toHaveText('Dezember 2026');
});

test('week navigation and the week title', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/display/flur?mode=week');
  await expect(page.locator('.tt-w')).toContainText('KW 49');
  await page.click('[data-act=next]');
  await expect(page.locator('.tt-w')).toContainText('KW 50');
  await page.click('[data-act=prev]');
  await page.click('[data-act=prev]');
  await expect(page.locator('.tt-w')).toContainText('KW 48');
});

test('swipe gestures navigate as a supplement to buttons', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 960 });
  await page.goto('/display/flur');
  await page.evaluate(() => {
    const el = document.querySelector('#r-month');
    /** @param {string} type @param {number} x */
    const fire = (type, x) => {
      const touch = new Touch({ identifier: 1, target: /** @type {Element} */ (el), clientX: x, clientY: 400 });
      el?.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === 'touchend' ? [] : [touch], changedTouches: [touch] }));
    };
    fire('touchstart', 500);
    fire('touchend', 300);
  });
  await expect(page.locator('.tt-m')).toHaveText('Januar 2027');
});

test('tapping a day opens its full agenda; closing returns to the view', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 960 });
  await page.goto('/display/flur');
  await page.click('td[data-v="2026-12-10"]');
  await expect(page.locator('#ov')).toBeVisible();
  await expect(page.locator('#r-day .dh')).toHaveText('Donnerstag, 10. Dezember 2026');
  // Calendar text is rendered as text, never as markup.
  await expect(page.locator('#r-day')).toContainText('Fußball <Turnier> "Finale"');
  expect(await page.locator('#r-day turnier').count()).toBe(0);
  await page.click('.ov-x');
  await expect(page.locator('#ov')).toBeHidden();
  await expect(page.locator('body')).toHaveClass(/mode-month/);
});

test('calendar filter hides a calendar and persists locally', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 960 });
  await page.goto('/display/flur');
  const wasteLabels = page.locator('#r-month .ev.c3');
  expect(await wasteLabels.count()).toBeGreaterThan(0);
  await page.click('.lg[data-v=waste]');
  await expect(page.locator('.lg[data-v=waste]')).toHaveAttribute('aria-pressed', 'false');
  await expect(wasteLabels).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.lg[data-v=waste]')).toHaveAttribute('aria-pressed', 'false');
  await expect(wasteLabels).toHaveCount(0);
  await page.click('.lg[data-v=waste]');
  await expect(page.locator('.lg[data-v=waste]')).toHaveAttribute('aria-pressed', 'true');
});

test('inactivity switches to standby; touch restores the previous state', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 960 });
  await page.goto('/display/idle');
  await page.click('[data-act=next]');
  await expect(page.locator('.tt-m')).toHaveText('Januar 2027');
  await page.click('[data-act=mode][data-v=week]');
  await expect(page.locator('body')).toHaveClass(/mode-standby/, { timeout: 8000 });
  await expect(page.locator('.sb-clk')).toBeVisible();
  await page.click('#sb');
  await expect(page.locator('body')).toHaveClass(/mode-week/);
  await page.click('[data-act=mode][data-v=month]');
  await expect(page.locator('.tt-m')).toHaveText('Januar 2027');
});

test('standby as start mode returns to the first calendar mode on touch', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.goto('/display/kueche');
  await expect(page.locator('body')).toHaveClass(/mode-standby/);
  await expect(page.locator('.sb-b .al')).toHaveCount(2);
  await page.click('#sb');
  await expect(page.locator('body')).toHaveClass(/mode-month/);
});

test('night window across midnight applies the night theme', async ({ page }) => {
  await page.goto('/display/nacht');
  await expect(page.locator('body')).toHaveClass(/night/);
  await page.goto('/display/flur');
  await expect(page.locator('body')).not.toHaveClass(/night/);
});

test('network errors keep the last view and show an indicator', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 960 });
  await page.goto('/display/flur');
  await page.route('**/api/v1/displays/**', (route) => route.abort());
  await page.evaluate(() => new Promise((resolve) => window.DF.view.request(resolve)));
  await expect(page.locator('body')).toHaveClass(/offline/);
  await expect(page.locator('#net')).toHaveText('Verbindung unterbrochen');
  await expect(page.locator('.tt-m')).toHaveText('Dezember 2026');
  await page.unroute('**/api/v1/displays/**');
  await page.evaluate(() => new Promise((resolve) => window.DF.view.request(resolve)));
  await expect(page.locator('body')).not.toHaveClass(/offline/);
});

test('no requests to external origins', async ({ page }) => {
  /** @type {string[]} */
  const external = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://127.0.0.1:18090/')) external.push(r.url());
  });
  await page.goto('/display/flur');
  await page.click('[data-act=next]');
  await page.waitForLoadState('networkidle');
  expect(external).toEqual([]);
});
