import { test as base, expect } from '@playwright/test';

// Capture failures across navigations, before the first page script runs.
const test = base.extend({
  runtimeErrors: [async ({ page }, use, testInfo) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.stack || error.message));
    await use(errors);
    if (errors.length) {
      await testInfo.attach('browser-errors', {
        body: JSON.stringify(errors, null, 2), contentType: 'application/json'
      });
    }
    expect(errors, 'Pages must finish initialization without uncaught errors').toEqual([]);
  }, { auto: true }]
});

test('首页完成初始化并显示文章入口', async ({ page }) => {
  const response = await page.goto('./');
  expect(response.status()).toBe(200);
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.locator('.bo-post-link').first()).toBeVisible();
  await expect(page.getByRole('button', { name: '切换为黑暗模式' })).toBeVisible();
});

test('手机导航管理隐藏状态、焦点、关闭和桌面切换', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手机抽屉导航');
  await page.goto('./');
  const sidebar = page.locator('#sidebar');
  const trigger = page.getByRole('button', { name: '打开导航', exact: true });
  const close = page.getByRole('button', { name: '关闭导航', exact: true });
  await expect(sidebar).toHaveAttribute('inert', '');
  await trigger.focus();
  await page.keyboard.press('Shift+Tab');
  expect(await sidebar.evaluate(element => element.contains(document.activeElement))).toBe(false);

  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(sidebar.getByRole('link', { name: 'rss', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(sidebar).toHaveAttribute('inert', '');

  await trigger.click();
  await close.click();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.locator('#mask').click({ position: { x: 300, y: 100 } });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('#main-wrapper')).not.toHaveAttribute('inert', '');
  await expect(page.locator('.bo-header-brand')).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await trigger.click();
  await sidebar.getByRole('link', { name: '专题', exact: true }).click();
  await expect(page.locator('#topbar-title')).toHaveText('专题');
  await expect(sidebar).toHaveAttribute('inert', '');
});

for (const [name, route] of [
  ['关于', 'about/'], ['专题', 'categories/'], ['归档', 'archives/'], ['标签', 'tags/']
]) {
  test(`${name}页面正常初始化`, async ({ page }) => {
    const response = await page.goto(route);
    expect(response.status()).toBe(200);
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.locator('#bo-theme-toggle')).toBeVisible();
  });
}

async function openArticle(page) {
  await page.goto('./');
  const link = page.locator('.bo-post-link').first();
  const title = await link.locator('h3').innerText();
  await link.click();
  await expect(page.locator('article[data-toc] > header h1')).toHaveText(title);
}

test('主题先跟随系统，手动选择后跨刷新和文章导航保留', async ({ page }) => {
  await page.goto('./');
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-bs-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(root).toHaveAttribute('data-bs-theme', 'dark');

  await page.getByRole('button', { name: '切换为明亮模式' }).click();
  await expect(root).toHaveAttribute('data-bs-theme', 'light');
  await page.reload();
  await expect(root).toHaveAttribute('data-bs-theme', 'light');
  await openArticle(page);
  await expect(root).toHaveAttribute('data-bs-theme', 'light');

  await page.getByRole('button', { name: '切换为黑暗模式' }).click();
  await page.reload();
  await expect(root).toHaveAttribute('data-bs-theme', 'dark');
  await expect(page.getByRole('button', { name: '切换为明亮模式' })).toBeVisible();
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', '#11151d');
});

for (const mode of ['light', 'dark']) {
  test(`${mode} 模式的首页、手机签名和正文配色正确`, async ({ page, isMobile }) => {
    const dark = mode === 'dark';
    await page.emulateMedia({ colorScheme: mode });
    await page.goto('./');
    await expect(page.locator('.bo-hero')).toHaveCSS('background-color', dark ? 'rgb(25, 31, 42)' : 'rgb(255, 255, 255)');
    await expect(page.locator('.bo-hero h1')).toHaveCSS('color', dark ? 'rgb(240, 243, 248)' : 'rgb(48, 49, 57)');
    if (isMobile) {
      await page.getByRole('button', { name: '打开导航' }).click();
      await expect(page.locator('#sidebar .site-subtitle')).toHaveCSS('color', dark ? 'rgb(163, 174, 192)' : 'rgb(98, 101, 117)');
    }

    await openArticle(page);
    await page.mouse.move(0, 0);
    await expect(page.locator('article[data-toc] > .content')).toHaveCSS('color', dark ? 'rgb(214, 220, 229)' : 'rgb(29, 29, 31)');
    await expect(page.locator('article[data-toc] > header h1')).toHaveCSS('color', dark ? 'rgb(240, 243, 248)' : 'rgb(29, 29, 31)');
  });
}

test('搜索文章后可以返回首页列表', async ({ page, isMobile }) => {
  await page.goto('./');
  const title = await page.locator('.bo-post-link h3').first().innerText();
  if (isMobile) await page.getByRole('button', { name: '打开搜索' }).click();
  const input = page.getByRole('searchbox', { name: '搜索文章' });
  await input.fill(title.slice(0, 8));
  await expect(page.locator('#search-results').getByRole('link', { name: title, exact: true })).toBeVisible();
  await input.fill('不存在的测试条目xyz');
  await expect(page.locator('#search-results')).toBeEmpty();
  await input.fill(title.slice(0, 8));
  await expect(page.locator('#search-results').getByRole('link', { name: title, exact: true })).toBeVisible();
  if (isMobile) await page.locator('#search-cancel').click();
  else await input.fill('');
  await expect(page.locator('.bo-post-link').first()).toBeVisible();
});

test('目录链接定位章节并恢复正文滚动', async ({ page, isMobile }) => {
  await openArticle(page);
  if (isMobile) {
    const popup = page.locator('#toc-popup');
    for (const method of ['button', 'backdrop']) {
      await page.getByRole('button', { name: '打开目录' }).click();
      const entry = page.locator('#toc-popup-content a.toc-link').last();
      const restingColor = await entry.evaluate(element => getComputedStyle(element).color);
      await entry.focus();
      await expect(entry).toHaveCSS('color', 'rgb(82, 109, 165)');
      if (method === 'button') await popup.getByRole('button', { name: 'Close' }).click();
      else await page.mouse.click(1, 1);
      await expect(popup).not.toBeVisible();

      await page.getByRole('button', { name: '打开目录' }).click();
      await expect(page.locator('#toc-popup-content a.toc-link').last()).toHaveCSS('color', restingColor);
      await page.keyboard.press('Escape');
      await expect(popup).not.toBeVisible();
    }
    await page.getByRole('button', { name: '打开目录' }).click();
  }
  const links = page.locator(isMobile ? '#toc-popup-content a.toc-link' : '#toc a.toc-link');
  const link = links.last();
  const fragment = await link.getAttribute('href');
  await link.click();
  await expect(page).toHaveURL(url => decodeURIComponent(url.hash) === decodeURIComponent(fragment));
  if (isMobile) await expect(page.locator('#toc-popup')).not.toBeVisible();

  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(0);
  await page.mouse.wheel(0, -200);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(before);

  if (isMobile) {
    await page.getByRole('button', { name: '打开目录' }).click();
    await expect(page.locator('#toc-popup')).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.locator('#toc-popup')).not.toBeVisible();
    await expect(page.locator('#toc a.toc-link').first()).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '打开目录' }).click();
    await expect(page.locator('#toc-popup-content a.toc-link').last()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#toc-popup')).not.toBeVisible();

    // Two activations in one frame must restore the reader's original setting.
    await page.evaluate(() => {
      document.documentElement.style.setProperty('scroll-behavior', 'smooth', 'important');
      const trigger = document.getElementById('toc-solo-trigger');
      for (let i = 0; i < 2; i++) {
        trigger.click();
        document.querySelector('#toc-popup-content a.toc-link:last-child').click();
      }
    });
    await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'smooth');
  }
});

test('返回顶部按钮将长文章滚回开头', async ({ page }) => {
  await openArticle(page);
  await page.locator('article[data-toc] > .content h2').last().scrollIntoViewIfNeeded();
  const button = page.locator('#back-to-top');
  await expect(button).toBeVisible();
  await button.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});
