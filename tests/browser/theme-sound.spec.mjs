import { test, expect } from '@playwright/test';

test('主题音效仅在手动切换时初始化，区分方向并及时休眠', async ({ page, context }) => {
  const requests = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('/theme-sound.min.js')) requests.push(request.url());
  });
  await page.addInitScript(() => {
    window.themeAudio = { contexts: 0, starts: [] };
    const NativeAudio = window.AudioContext;
    window.AudioContext = class extends NativeAudio {
      constructor(...args) {
        super(...args);
        window.themeAudio.contexts++;
        window.themeAudio.context = this;
      }
      createBufferSource() {
        const source = super.createBufferSource();
        const start = source.start.bind(source);
        source.start = (...args) => {
          window.themeAudio.starts.push(Number(source.playbackRate.value.toFixed(2)));
          start(...args);
        };
        return source;
      }
    };
  });
  await page.goto('./');
  expect(requests).toHaveLength(0);
  expect(await page.evaluate(() => window.themeAudio.contexts)).toBe(0);
  await page.locator('#bo-theme-toggle').evaluate(button => button.click());
  await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark');
  expect(requests).toHaveLength(0);
  await page.locator('#bo-theme-toggle').evaluate(button => button.click());
  await page.getByRole('button', { name: '切换为黑暗模式' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark');
  await expect.poll(() => page.evaluate(() => window.themeAudio.starts)).toEqual([0.95]);
  await expect.poll(() => page.evaluate(() => window.themeAudio.context.state)).toBe('suspended');
  await page.getByRole('button', { name: '切换为明亮模式' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.themeAudio.starts)).toEqual([0.95, 1.25]);
  expect(requests).toHaveLength(1);
  expect(await page.evaluate(() => window.themeAudio.contexts)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.themeAudio.context.state)).toBe('suspended');
  const otherTab = await context.newPage();
  await otherTab.goto(page.url());
  await otherTab.evaluate(() => localStorage.setItem('theme', 'dark'));
  await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark');
  expect(await page.evaluate(() => window.themeAudio.starts)).toEqual([0.95, 1.25]);
  await otherTab.close();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark');
  expect(await page.evaluate(() => window.themeAudio.contexts)).toBe(0);
});

for (const failure of ['unsupported', 'blocked']) {
  test(`音频 ${failure} 时主题按钮仍能正常工作`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(mode => {
      if (mode === 'unsupported') {
        window.AudioContext = undefined;
        window.webkitAudioContext = undefined;
      } else {
        window.AudioContext.prototype.resume = () => Promise.reject(new Error('Audio blocked'));
      }
    }, failure);
    await page.goto('./');
    await page.getByRole('button', { name: '切换为黑暗模式' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark');
    await page.getByRole('button', { name: '切换为明亮模式' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'light');
    expect(errors).toEqual([]);
  });
}
