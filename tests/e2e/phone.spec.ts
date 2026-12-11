// What a person does on a phone: open Nour, add a background, make the video, save it.
// Never presses Play.
import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

const file = (n: string) => path.join(import.meta.dirname, 'files', n);

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as any).__errors = errors;
  await page.addInitScript(() => {
    localStorage.setItem('ayahsync-lang', 'en');
    // stand-in for the phone's share sheet: records what Nour hands to it
    (window as any).__shared = null;
    navigator.canShare = () => true;
    navigator.share = async (d: ShareData) => { (window as any).__shared = { files: (d.files ?? []).map((f) => `${f.name}|${f.type}|${f.size}`), text: d.text ?? null }; };
  });
  await page.goto('/?phone=1');
  await expect(page.locator('.ph')).toBeVisible();
});

test.afterEach(async ({ page }) => {
  expect((page as any).__errors, 'page errors').toEqual([]);
});

const tab = (page: Page, name: string) => page.locator('.ph .tabs button, .ph nav button, .ph .bar button').filter({ hasText: new RegExp(`^${name}$`) }).first();
const previewPixel = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('.ph canvas.pv')!;
    return [...c.getContext('2d')!.getImageData(c.width >> 1, (c.height * 0.12) | 0, 1, 1).data].slice(0, 3);
  });

test('opens with the first surah ready', async ({ page }) => {
  await expect(page.locator('.ph canvas.pv')).toBeVisible();
});

test('a background video shows in the preview at once', async ({ page }) => {
  await tab(page, 'Background').click();
  await page.locator('.ph .clip.add input').setInputFiles(file('red.mp4'));
  await expect(page.locator('.ph .clip[data-clip]')).toHaveCount(1, { timeout: 5_000 });
  await expect.poll(() => previewPixel(page), { timeout: 3_000 }).toEqual([expect.any(Number), expect.any(Number), expect.any(Number)]);
  const [r, g, b] = await previewPixel(page);
  expect(r > 200 && g < 60 && b < 60, `preview is red, got ${r},${g},${b}`).toBe(true);
});

test('a background picture shows in the preview at once', async ({ page }) => {
  await tab(page, 'Background').click();
  await page.locator('.ph .clip.add input').setInputFiles(file('blue.jpg'));
  await expect(page.locator('.ph .clip[data-clip]')).toHaveCount(1, { timeout: 5_000 });
  await expect.poll(async () => { const [r, g, b] = await previewPixel(page); return b > 200 && r < 60 && g < 60; }, { timeout: 3_000 }).toBe(true);
});

test('makes the video and saves it', async ({ page, browserName }) => {
  await tab(page, 'Background').click();
  await page.locator('.ph .clip.add input').setInputFiles(file('red.mp4'));
  await expect(page.locator('.ph .clip[data-clip]')).toHaveCount(1, { timeout: 5_000 });
  await tab(page, 'Export').click();
  if (browserName === 'webkit') {
    // iPhone: Make video, then Save to Photos opens the share sheet with the video alone
    await page.getByRole('button', { name: 'Make video' }).click({ timeout: 90_000 });
    const save = page.getByRole('button', { name: 'Save to Photos' });
    await expect(save).toBeVisible({ timeout: 4 * 60_000 });
    await save.click();
    const shared = await page.evaluate(() => (window as any).__shared);
    expect(shared?.text ?? null).toBeNull();
    expect(shared?.files?.[0]).toMatch(/\.mp4\|video\/mp4\|\d{5,}/);
  } else {
    const dl = page.waitForEvent('download', { timeout: 4 * 60_000 });
    await page.getByRole('button', { name: 'Save video' }).click({ timeout: 90_000 });
    expect((await dl).suggestedFilename()).toMatch(/\.mp4$/);
  }
});
