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
  await expect(sidebar).toHaveCSS('width', '80px');
  await expect(sidebar.locator('.bo-brand,.site-subtitle')).toHaveCount(0);
  await expect(sidebar.locator('#avatar')).toHaveCSS('width', '44px');
  await expect(sidebar.getByRole('link', { name: '首页', exact: true })).toBeVisible();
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

for (const [name, route] of [['首页', './'], ['专题', 'categories/'], ['归档', 'archives/']]) {
  test(`${name}手机关闭按钮触屏无外框、键盘有焦点提示`, async ({ page, isMobile }) => {
    test.skip(!isMobile, '手机抽屉导航');
    await page.goto(route);
    const trigger = page.getByRole('button', { name: '打开导航', exact: true });
    const close = page.getByRole('button', { name: '关闭导航', exact: true });

    // Begin with keyboard focus, then switch to touch to cover retained focus.
    await trigger.focus();
    await trigger.tap();
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS('outline-style', 'none');
    await close.tap();
    await expect(trigger).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS('outline-style', 'solid');
    await expect(close).toHaveCSS('outline-width', '3px');

    // Switching back to touch should immediately remove the ring.
    await close.tap();
    await trigger.tap();
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS('outline-style', 'none');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS('outline-style', 'solid');
  });
}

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
  test(`${mode} 模式的首页、手机导航和正文配色正确`, async ({ page, isMobile }) => {
    const dark = mode === 'dark';
    await page.emulateMedia({ colorScheme: mode });
    await page.goto('./');
    await expect(page.locator('.bo-hero')).toHaveCSS('background-color', dark ? 'rgb(25, 31, 42)' : 'rgb(255, 255, 255)');
    await expect(page.locator('.bo-hero h1')).toHaveCSS('color', dark ? 'rgb(240, 243, 248)' : 'rgb(48, 49, 57)');
    if (isMobile) {
      await page.getByRole('button', { name: '打开导航' }).click();
      await expect(page.locator('#sidebar')).toHaveCSS('background-color', dark ? 'rgb(21, 29, 43)' : 'rgb(247, 249, 255)');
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
  await expect(page.locator('#search-results')).toContainText('没有找到相关文章');
  await page.getByRole('button', { name: '清空搜索', exact: true }).click();
  await expect(input).toHaveValue('');
  await input.fill(title.slice(0, 8));
  await expect(page.locator('#search-results').getByRole('link', { name: title, exact: true })).toBeVisible();
  if (isMobile) await page.locator('#search-cancel').click();
  else await input.fill('');
  await expect(page.locator('.bo-post-link').first()).toBeVisible();
});

test('搜索库失败可重试且加载期间使用最新查询', async ({ page, isMobile }) => {
  let requests = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/simple-jekyll-search.min.js', async route => {
    requests++;
    if (requests === 1) await route.fulfill({ status: 503, body: '' });
    else {
      await gate;
      await route.continue();
    }
  });
  await page.goto('./');
  const title = await page.locator('.bo-post-link h3').first().innerText();
  expect(requests).toBe(0);
  if (isMobile) await page.getByRole('button', { name: '打开搜索' }).click();
  const input = page.getByRole('searchbox', { name: '搜索文章' });
  await input.fill(title.slice(0, 2));
  await expect(page.getByRole('button', { name: '重新加载', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '重新加载', exact: true }).click();
  await input.fill('不存在的中间查询');
  await input.fill(title);
  await input.blur();
  await input.focus();
  await expect.poll(() => requests).toBe(2);
  release();
  await expect(page.locator('#search-results').getByRole('link', { name: title, exact: true })).toBeVisible();
  expect(requests).toBe(2);
});

test('归档无需日期库且搜索和主题切换正常', async ({ page, isMobile }) => {
  const requested = [];
  page.on('request', request => requested.push(request.url()));
  await page.goto('archives/');
  await expect(page.locator('#archives .bo-archive-date').first()).toBeVisible();
  expect(requested.some(url => /dayjs|simple-jekyll-search|loading-attribute-polyfill|\/misc\.min\.js/.test(url))).toBe(false);
  const date = await page.locator('#archives .bo-archive-date').first().innerText();
  const title = await page.locator('#archives li a').first().innerText();
  await page.getByRole('button', { name: '切换为黑暗模式' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark');
  await expect(page.locator('#archives .bo-archive-date').first()).toHaveText(date);
  if (isMobile) await page.getByRole('button', { name: '打开搜索' }).click();
  await page.getByRole('searchbox', { name: '搜索文章' }).fill(title);
  await expect(page.locator('#search-results').getByRole('link', { name: title, exact: true })).toBeVisible();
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

test('手机目录关闭动画被取消后仍可关闭并重新打开', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手机目录弹窗');
  await openArticle(page);
  const popup = page.locator('#toc-popup');
  await page.getByRole('button', { name: '打开目录' }).click();
  const cancelled = await popup.evaluate(dialog => {
    dialog.querySelector('#toc-popup-close').click();
    const animations = dialog.getAnimations();
    animations.forEach(animation => animation.cancel());
    return animations.length;
  });
  expect(cancelled).toBeGreaterThan(0);
  await expect(popup).not.toBeVisible();
  await expect(popup).not.toHaveAttribute('closing');
  await expect(page.locator('html')).not.toHaveClass(/overflow-hidden/);
  await expect(page.locator('body')).not.toHaveClass(/overflow-hidden/);
  await page.getByRole('button', { name: '打开目录' }).click();
  await expect(popup).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popup).not.toBeVisible();
});

test('手机目录无动画时连续关闭仍可重新打开', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手机目录弹窗');
  await openArticle(page);
  await page.addStyleTag({ content: '#toc-popup { animation: none !important; }' });
  const popup = page.locator('#toc-popup');
  await page.getByRole('button', { name: '打开目录' }).click();
  await popup.getByRole('button', { name: 'Close' }).evaluate(button => {
    button.click();
    button.click();
  });
  await expect(popup).not.toBeVisible();
  await expect(popup).not.toHaveAttribute('closing');
  await expect(page.locator('html')).not.toHaveClass(/overflow-hidden/);
  await page.getByRole('button', { name: '打开目录' }).click();
  await expect(popup).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popup).not.toBeVisible();
});

test('返回顶部按钮将长文章滚回开头', async ({ page }) => {
  await openArticle(page);
  await page.locator('article[data-toc] > .content h2').last().scrollIntoViewIfNeeded();
  const button = page.locator('#back-to-top');
  await expect(button).toBeVisible();
  await button.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});


test('首屏避免图标字体和搜索索引，搜索失败后可以重试', async ({ page, isMobile }) => {
  const requested = [];
  page.on('request', request => requested.push(new URL(request.url()).pathname));
  let indexRequests = 0;
  await page.route('**/assets/js/data/search.json', route => {
    indexRequests++;
    return indexRequests === 1
      ? route.fulfill({ status: 503, body: 'Unavailable' })
      : route.continue();
  });
  await page.goto('./');
  expect(requested.some(path => /search\.json|simple-jekyll-search|loading-attribute-polyfill|relativeTime|\.woff2?$/.test(path))).toBe(false);
  await expect(page.locator('meta[name="viewport"]')).not.toHaveAttribute('content', /user-scalable=no/);
  const title = await page.locator('.bo-post-link h3').first().innerText();
  if (isMobile) await page.getByRole('button', { name: '打开搜索' }).click();
  await page.getByRole('searchbox', { name: '搜索文章' }).fill(title.slice(0, 8));
  await page.getByRole('button', { name: '重新加载', exact: true }).click();
  await expect(page.locator('#search-results').getByRole('link', { name: title, exact: true })).toBeVisible();
  expect(indexRequests).toBe(2);
});


test('代码复制写入剪贴板并显示成功图标', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openArticle(page);
  const header = page.locator('article[data-toc] .code-header').first();
  const code = header.locator('xpath=following-sibling::*').locator('.rouge-code').first();
  const expected = (await code.innerText()).trim();
  await header.getByRole('button', { name: 'copy', exact: true }).click();
  await expect(header.locator('i.fa-check')).toBeVisible();
  await expect.poll(() => page.evaluate(async () => (await navigator.clipboard.readText()).trim())).toBe(expected);
});


for (const motion of ['reduce', 'no-preference']) {
  test(`专题展开收起、键盘与连续点击，动画偏好 ${motion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await page.goto('categories/');
    const topic = page.locator('.bo-topic').first();
    const summary = topic.locator('summary');
    const panel = topic.locator('.bo-topic-panel');
    await expect(topic).not.toHaveAttribute('open');
    await expect(panel.getByRole('link').first()).not.toBeVisible();
    // Only the test DOM gets a second topic, to verify normal-flow displacement.
    await topic.evaluate(element => element.after(element.cloneNode(true)));
    const next = page.locator('.bo-topic').nth(1);
    const before = await next.evaluate(element => element.getBoundingClientRect().top);
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(panel.getByRole('link').first()).toBeVisible();
    await expect.poll(() => topic.evaluate(element => element.getAnimations().length)).toBe(0);
    const after = await next.evaluate(element => element.getBoundingClientRect().top);
    expect(after - before).toBeGreaterThan(50);
    await expect(panel).not.toHaveAttribute('inert');
    await page.keyboard.press('Space');
    await expect(topic).not.toHaveAttribute('open');
    await expect(panel).toHaveAttribute('inert', '');
    expect(await next.evaluate(element => element.getBoundingClientRect().top)).toBeCloseTo(before, 0);
    // Interrupted transitions must use the current height and settle on the last intent.
    await summary.evaluate(element => { for (let i = 0; i < 5; i++) element.click(); });
    await expect.poll(() => topic.evaluate(element => element.getAnimations().length)).toBe(0);
    await expect(topic).toHaveAttribute('open', '');
    await expect(panel.getByRole('link').first()).toBeVisible();
    await summary.click();
    await expect(topic).not.toHaveAttribute('open');
    await page.reload();
    await expect(page.locator('.bo-topic').first()).not.toHaveAttribute('open');
  });
}
