import { test as base, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import postcss from 'postcss';

// Capture failures across navigations, before the first page script runs.
const test = base.extend({
  runtimeErrors: [async ({ page }, use, testInfo) => {
    const errors = [];
    const legacyScripts = [];
    const legacyStyles = [];
    page.on('pageerror', error => errors.push(error.stack || error.message));
    page.on('request', request => {
      if (/\/assets\/js\/dist\/(home|post|page|misc|commons|categories|theme)\.min\.js|\/assets\/lib\/(dayjs|clipboard)\/|\/tocbot[^/]*\.js(?:[?#]|$)/.test(request.url())) {
        legacyScripts.push(request.url());
      }
      if (/\/assets\/css\/(jekyll-theme-chirpy|icons|themes|light-air|journal)\.css(?:[?#]|$)|\/tocbot[^/]*\.css(?:[?#]|$)/.test(request.url())) {
        legacyStyles.push(request.url());
      }
    });
    await use(errors);
    if (errors.length) {
      await testInfo.attach('browser-errors', {
        body: JSON.stringify(errors, null, 2), contentType: 'application/json'
      });
    }
    expect(errors, 'Pages must finish initialization without uncaught errors').toEqual([]);
    expect(legacyScripts, 'Pages must use the owned runtime instead of legacy page bundles').toEqual([]);
    expect(legacyStyles, 'Pages must load the shared and page styles instead of full source stylesheets').toEqual([]);
  }, { auto: true }]
});

test('博客入口直接展示文章索引', async ({ page }) => {
  const response = await page.goto('./');
  expect(response.status()).toBe(200);
  await expect(page.getByRole('heading', { name: '全部文章' })).toHaveCSS('position', 'absolute');
  await expect(page.locator('.bo-archive-list a').first()).toBeVisible();
  await expect(page.getByRole('link', { name: '首页', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '切换为黑暗模式' })).toBeVisible();
  const archive = await page.locator('.bo-archive').boundingBox();
  const controls = page.getByRole('group', { name: '文章浏览方式' });
  await expect(controls.getByRole('button', { name: '按时间' })).toHaveAttribute('aria-pressed', 'true');
  const bounds = await controls.boundingBox();
  expect(bounds.x + bounds.width / 2).toBeCloseTo(archive.x + archive.width / 2, 0);
  const topbar = await page.locator('#topbar').boundingBox();
  expect(topbar.x).toBeCloseTo(archive.x, 0);
  expect(topbar.width).toBeCloseTo(archive.width, 0);
  await expect(controls).toHaveCSS('border-radius', '9999px');
  const year = page.locator('.bo-archive-year-title').first();
  expect(await year.evaluate(element => getComputedStyle(element, '::after').borderTopWidth)).toBe('1px');
  await expect(page.getByRole('searchbox')).not.toBeVisible();
});

test.describe('禁用脚本', () => {
  test.use({ javaScriptEnabled: false });

  test('文章列表可正常浏览', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('.bo-archive-list a').first()).toBeVisible();
    await expect(page.getByRole('searchbox')).not.toBeVisible();
  });

  test('正文和代码块采用系统暗色配色', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('./posts/claude-code-four-working-habits/');
    await expect(page.locator('html')).not.toHaveAttribute('data-bs-theme', /.+/);
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(17, 21, 29)');
    const block = page.locator('main div.highlight').first();
    await expect(block).toHaveCSS('background-color', 'rgb(40, 42, 54)');
    await expect(block).toHaveCSS('color', 'rgb(248, 248, 242)');
  });
});

test('日期在禁用脚本和不同时区时保持构建结果', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, timezoneId: 'Pacific/Honolulu' });
  const page = await context.newPage();
  try {
    await page.goto('./');
    await expect(page.locator('.bo-archive-date').first()).toHaveText('12/26');
    await page.goto('./posts/write-prompts-like-assigning-tasks-to-an-intern/');
    const date = page.locator('.bo-post-details time').first();
    await expect(date).toHaveText('2026/10/26');
    await expect(date).toHaveAttribute('datetime', '2026-10-26T16:49:00+08:00');
    await expect(date).toHaveAttribute('data-bs-title', '2026/10/26 16:49 +08:00');
    await expect(page.locator('[data-ts], [data-df]')).toHaveCount(0);
    expect(await page.locator('script[src*="dayjs"]').count()).toBe(0);
  } finally {
    await context.close();
  }
});

test('每页只提供一组站点导航和订阅入口', async ({ page, baseURL }) => {
  await openArticle(page);
  const header = page.getByRole('banner');
  await expect(header.getByRole('link')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'GitHub', exact: true })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'RSS 订阅', exact: true })).toHaveCount(1);
  await header.getByRole('link', { name: '吴博的网络日志' }).click();
  await expect(page).toHaveURL(baseURL);
  await expect(page.getByRole('button', { name: '按时间', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('文章索引适配手机、平板和桌面的布局间距', async ({ page }) => {
  await page.goto('./');
  for (const [width, padding] of [[390, '16px'], [900, '24px'], [1280, '36px']]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole('main')).toHaveCSS('padding-top', padding);
  }
});

test('索引和文章按需加载按内容版本化的样式', async ({ page, baseURL }) => {
  const responses = new Map();
  page.on('response', response => {
    if (response.request().resourceType() === 'stylesheet') responses.set(response.url(), response);
  });

  async function checkStyles(names) {
    await page.waitForLoadState();
    const styles = await page.locator('link[rel="stylesheet"][href*="/assets/css/runtime/"]').evaluateAll(links =>
      links.map(link => ({ href: link.href, loaded: Boolean(link.sheet) }))
    );
    const expectedPaths = names.map(name => new URL(`assets/css/runtime/${name}.min.css`, baseURL).pathname);
    expect(styles.map(style => new URL(style.href).pathname)).toEqual(expectedPaths);
    for (const { href, loaded } of styles) {
      expect(loaded, href).toBe(true);
      const response = responses.get(href);
      expect(response?.status(), href).toBe(200);
      const version = createHash('sha256').update(await response.body()).digest('hex');
      expect(new URL(href).search, href).toBe(`?v=${version}`);
    }
    responses.clear();
  }

  await page.goto('./');
  await checkStyles(['common', 'index']);
  await openArticle(page);
  await checkStyles(['common', 'article']);
});

test('普通页面的行内代码保留共享样式', async ({ page }) => {
  await page.goto('about/');
  await expect(page.locator('link[href*="/runtime/article.min.css?"]')).toHaveCount(0);
  await page.locator('main .content').evaluate(content => {
    const code = document.createElement('code');
    code.className = 'language-plaintext highlighter-rouge';
    code.textContent = 'inline example';
    content.append(code);
  });
  const inline = page.locator('main code.highlighter-rouge');
  await expect(inline).toHaveCSS('padding', '3px 5px');
  await expect(inline).toHaveCSS('border-radius', '6px');
});

test('普通页面的表格和引用按需加载正文样式', async ({ page }) => {
  await page.goto('browser-fixtures/standalone-rich-text/');
  await expect(page.locator('link[href*="/runtime/article.min.css?"]')).toHaveCount(1);
  await expect(page.locator('script[src*="/runtime/article.min.js"]')).toHaveCount(0);
  await expect(page.locator('main blockquote')).toHaveCSS('border-left-width', '3px');
  await expect(page.locator('main .table-wrapper table')).toBeVisible();
});

for (const [name, route] of [
  ['关于', 'about/'], ['文章', './'], ['标签', 'tags/']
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
  // Media and code fixtures below target this article, regardless of publication order.
  const link = page.locator('#archive-timeline a[href$="/posts/write-prompts-like-assigning-tasks-to-an-intern/"]');
  const title = await link.locator('.bo-archive-link-title').innerText();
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
  test(`${mode} 模式正文链接兼容旧版 Safari 的下划线解析`, async ({ page }) => {
    // Safari before 26.2 ignores unprefixed decoration shorthands containing
    // color/style/thickness. Model that parsing rule on the shipped CSS.
    await page.route('**/assets/css/runtime/*.css*', async route => {
      const response = await route.fetch();
      const css = postcss.parse(await response.text());
      css.walkDecls('text-decoration', declaration => {
        if (declaration.value.trim().split(/\s+/).length > 1) declaration.remove();
      });
      await route.fulfill({ response, body: css.toString() });
    });
    await page.emulateMedia({ colorScheme: mode });
    await page.goto('./posts/claude-code-four-working-habits/');
    const link = page.locator('article .content a[href]:not(.anchor):not(.img-link)').first();
    await expect(link).toHaveCSS('text-decoration-line', 'underline');
    await expect(link).toHaveCSS('text-decoration-thickness', '2px');
    await expect(link).toHaveCSS('text-decoration-color', mode === 'dark' ? 'rgb(56, 189, 248)' : 'rgb(14, 165, 233)');
  });

  test(`${mode} 模式正文链接在鼠标和触摸交互后保留下划线`, async ({ page, isMobile }) => {
    await page.emulateMedia({ colorScheme: mode });
    await page.goto('./posts/claude-code-four-working-habits/');
    const link = page.locator('article[data-toc] .content a[href]:not(.anchor):not(.img-link)').first();
    const underline = mode === 'dark' ? 'rgb(56, 189, 248)' : 'rgb(14, 165, 233)';
    const checkLink = async () => {
      await expect(link).toHaveCSS('text-decoration-line', 'underline');
      await expect(link).toHaveCSS('text-decoration-color', underline);
      await expect(link).toHaveCSS('text-decoration-thickness', '2px');
      await expect(link).toHaveCSS('border-bottom-width', '0px');
      expect(await link.evaluate(a => getComputedStyle(a, '::after').display)).toBe('inline-block');
    };
    await checkLink();
    await link.hover();
    await checkLink();
    if (isMobile) {
      // Keep the real link in place while inspecting the touch hover state.
      await link.evaluate(a => a.addEventListener('click', event => event.preventDefault()));
      await link.tap();
      await checkLink();
    }
    await link.focus();
    await checkLink();
  });

  test(`${mode} 模式的文章索引和正文配色正确`, async ({ page }) => {
    const dark = mode === 'dark';
    await page.emulateMedia({ colorScheme: mode });
    await page.goto('./');
    await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', dark ? '#101217' : '#faf8f5');
    await expect(page.locator('body')).toHaveCSS('background-color', dark ? 'rgb(16, 18, 23)' : 'rgb(250, 248, 245)');
    await expect(page.locator('.bo-archive-year-title').first()).toHaveCSS('color', dark ? 'rgb(119, 128, 150)' : 'rgb(117, 111, 104)');
    const activeColor = dark ? 'rgb(129, 163, 241)' : 'rgb(174, 78, 29)';
    await expect(page.getByRole('button', { name: '按时间' })).toHaveCSS('color', activeColor);

    await openArticle(page);
    await page.mouse.move(0, 0);
    await expect(page.locator('article[data-toc] > .content')).toHaveCSS('color', dark ? 'rgb(214, 220, 229)' : 'rgb(29, 29, 31)');
    await expect(page.locator('article[data-toc] > header h1')).toHaveCSS('color', dark ? 'rgb(240, 243, 248)' : 'rgb(29, 29, 31)');
  });
}

test('专题列表在手机和桌面可折叠并保留文章入口', async ({ page, isMobile }) => {
  await page.goto('./');
  await page.getByRole('button', { name: '按主题', exact: true }).click();
  const topic = page.locator('.bo-archive-topic').first();
  const list = topic.getByRole('list', { includeHidden: true });
  const toggle = topic.getByRole('button', { includeHidden: true });
  await expect(list).toBeVisible();
  await expect(toggle).toHaveAccessibleName(/AI 使用技巧 \d+ 篇/);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(list.locator('time')).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(list).toBeHidden();
  await expect(topic.getByText(/提示词、AI 编程工具/)).toBeVisible();
  await toggle.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(list).toBeVisible();

  if (isMobile) {
    await page.setViewportSize({ width: 320, height: 740 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  }
  const article = list.getByRole('link').first();
  expect(await article.evaluate(link => getComputedStyle(link, '::after').content)).toBe('none');
  const bookTitle = list.getByText(/^《驾驭 AI 编程》/).first();
  const plainTitle = list.getByText('像给实习生布置任务一样写提示词', { exact: true });
  expect(parseFloat(await bookTitle.evaluate(title => getComputedStyle(title).textIndent))).toBeLessThan(0);
  await expect(plainTitle).toHaveCSS('text-indent', '0px');
  const path = await article.getAttribute('href');
  await article.click();
  expect(new URL(page.url()).pathname).toBe(path);
});

test('全文搜索展示正文及分类标签的命中，并可返回完整列表', async ({ page }) => {
  await page.goto('./');
  const rows = page.locator('.bo-archive-list li:visible');
  await expect(rows.first()).toBeVisible();
  const total = await rows.count();
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  const input = page.getByRole('searchbox', { name: '搜索文章' });
  await expect(input).toBeFocused();
  await expect(rows).toHaveCount(0);
  await input.fill('   ');
  await expect(rows).toHaveCount(0);
  await input.fill('recorderconfig');
  await expect(rows).toHaveCount(1);
  await expect(rows.first().locator('.bo-archive-link-title')).toContainText('（三）：验证');
  await expect(rows.first().locator('.bo-archive-snippet mark')).toHaveText('RecorderConfig');
  await expect(page.getByRole('status')).toHaveText('找到 1 篇文章');

  await page.getByRole('button', { name: '按主题', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'AI 使用技巧' })).toBeVisible();
  await expect(page.locator('#archive-topics .bo-archive-list li:visible')).toHaveCount(total);
  await expect(page.getByRole('searchbox')).not.toBeVisible();
  await page.getByRole('button', { name: '按时间', exact: true }).click();
  await expect(rows).toHaveCount(total);
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(input).toHaveValue('recorderconfig');
  await expect(rows).toHaveCount(1);

  await input.fill('(三):验证');
  await expect(rows).toHaveCount(1);
  await expect(rows.first().locator('a mark')).toHaveText('（三）：验证');

  await input.fill('ai');
  const metadataMatch = rows.filter({ has: page.locator('a[href$="/posts/claude-code-four-working-habits/"]') });
  await expect(metadataMatch.locator('.bo-archive-snippet')).toContainText('分类：AI 使用技巧 · 标签：AI 编程');
  await expect(metadataMatch.locator('.bo-archive-snippet mark')).toHaveText(['AI', 'AI']);

  await input.fill('不存在的测试条目xyz');
  await expect(rows).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('没有找到相关文章');
  await page.getByRole('button', { name: '清空搜索', exact: true }).click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await expect(rows).toHaveCount(0);
  await page.getByRole('button', { name: '按时间', exact: true }).click();
  await expect(rows).toHaveCount(total);
  await expect(rows.locator('mark')).toHaveCount(0);
});

test('索引首次聚焦才请求，失败可重试且加载期间使用最新查询', async ({ page }) => {
  let requests = 0;
  const { promise: gate, resolve: release } = Promise.withResolvers();
  await page.route('**/assets/js/data/search.json', async route => {
    requests++;
    if (requests === 1) await route.fulfill({ status: 503, body: '' });
    else {
      await gate;
      await route.continue();
    }
  });
  await page.goto('./');
  const results = page.locator('.bo-archive-list li:visible');
  const title = await results.first().locator('.bo-archive-link-title').innerText();
  expect(requests).toBe(0);

  await page.getByRole('button', { name: '搜索', exact: true }).click();
  const input = page.getByRole('searchbox', { name: '搜索文章' });
  await expect.poll(() => requests).toBe(1);
  await input.fill(title.slice(0, 2));
  await expect(page.getByRole('button', { name: '重新加载', exact: true })).toBeVisible();
  await expect(results).toHaveCount(0);
  try {
    await page.getByRole('button', { name: '重新加载', exact: true }).click();
    await input.fill('不存在的中间查询');
    await input.fill(title);
    await expect(results).toHaveCount(0);
    await input.blur();
    await input.focus();
    await expect.poll(() => requests).toBe(2);
  } finally {
    release();
  }
  await expect(results).toHaveCount(1);
  await expect(results.first().locator('.bo-archive-link-title')).toHaveText(title);
  expect(requests).toBe(2);
});

test('文章索引按年显示日期，搜索和主题切换正常', async ({ page, isMobile }) => {
  const requested = [];
  page.on('request', request => requested.push(request.url()));
  await page.goto('./');
  const dates = page.locator('#archive-timeline .bo-archive-date');
  const firstTitle = page.locator('.bo-archive-link-title').first();
  await expect(dates.first()).toBeVisible();
  await expect(dates.first()).toHaveCSS('font-variant-numeric', 'tabular-nums');
  expect(parseFloat(await firstTitle.evaluate(element => getComputedStyle(element).textIndent))).toBeLessThan(0);
  for (const date of await dates.all()) {
    await expect(date).toHaveText(/^\d{2}\/\d{2}$/);
    await expect(date).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/);
    expect(await date.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  const dateBox = await dates.first().boundingBox();
  const titleBox = await firstTitle.boundingBox();
  expect(titleBox.x - dateBox.x - dateBox.width).toBeGreaterThanOrEqual(8);
  if (!isMobile) {
    const firstRow = page.locator('#archive-timeline .bo-archive-list li').first();
    const readTime = firstRow.locator('.bo-archive-read-time');
    await expect(readTime).toHaveCSS('opacity', '0');
    await firstRow.getByRole('link').hover();
    await expect(readTime).toHaveCSS('opacity', '1');
    await expect(readTime).toHaveText(/^\s*\d+\s+分钟\s*$/);
    await expect(dates.first()).toHaveCSS('color', 'rgb(174, 78, 29)');
    await page.mouse.move(0, 0);
  }
  expect(requested.some(url => /dayjs|simple-jekyll-search|loading-attribute-polyfill|\/misc\.min\.js/.test(url))).toBe(false);
  const date = await dates.first().innerText();
  const title = await firstTitle.innerText();
  await page.getByRole('button', { name: '切换为黑暗模式' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark');
  await expect(dates.first()).toHaveText(date);
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await page.getByRole('searchbox', { name: '搜索文章' }).fill(title);
  const results = page.locator('.bo-archive-list li:visible');
  await expect(results).toHaveCount(1);
  await expect(results.first().locator('.bo-archive-link-title')).toHaveText(title);
});

test('弹出目录逐级缩进三级和四级标题', async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 900, height: 844 });
  await page.goto('./posts/harnessing-ai-coding-constrain/');
  await page.getByRole('button', { name: '打开目录' }).click();

  const popup = page.locator('#toc-popup-content');
  const branch = popup.locator(':scope > .toc-list > li').filter({
    has: page.getByRole('link', { name: '软约束：把项目里的判断依据写清楚', exact: true })
  });
  const parent = branch.locator(':scope > a');
  const child = branch.getByRole('link', { name: '写什么：记录智能体难以猜准的约定', exact: true });
  const grandchild = branch.getByRole('link', { name: '目录结构与架构边界', exact: true });
  const [parentBox, childBox, grandchildBox] = await Promise.all([parent, child, grandchild].map(link => link.boundingBox()));
  expect(childBox.x - parentBox.x).toBeGreaterThanOrEqual(12);
  expect(grandchildBox.x - childBox.x).toBeGreaterThanOrEqual(12);
});

test('目录链接定位章节并恢复正文滚动', async ({ page, isMobile, browserName }) => {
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
  // Mobile WebKit has no wheel input; use a native key to verify scrolling unlocks.
  if (isMobile && browserName === 'webkit') await page.keyboard.press('PageUp');
  else await page.mouse.wheel(0, -200);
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
  const button = page.locator('#back-to-top');
  await page.evaluate(() => window.scrollTo({ top: 49, behavior: 'instant' }));
  await expect(button).not.toHaveClass(/show/);
  await page.evaluate(() => window.scrollTo({ top: 51, behavior: 'instant' }));
  await expect(button).toHaveClass(/show/);
  await page.reload();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50);
  await expect(button).toHaveClass(/show/);
  await page.locator('article[data-toc] > .content h2').last().scrollIntoViewIfNeeded();
  await expect(button).toBeVisible();
  await button.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('公共初始化避免同步读取样式和滚动布局', async ({ page }) => {
  await page.addInitScript(() => {
    window.startupLayoutReads = { style: 0, scroll: 0 };
    const fromCommon = () => new Error().stack?.includes('/assets/js/runtime/common.min.js');
    const computedStyle = window.getComputedStyle;
    window.getComputedStyle = function (...args) {
      if (fromCommon()) window.startupLayoutReads.style++;
      return computedStyle.apply(this, args);
    };
    const scrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
    Object.defineProperty(window, 'scrollY', {
      ...scrollY,
      get() {
        if (fromCommon()) window.startupLayoutReads.scroll++;
        return scrollY.get.call(this);
      }
    });
  });
  await openArticle(page);
  expect(await page.evaluate(() => window.startupLayoutReads)).toEqual({ style: 0, scroll: 0 });
});

test('手机目录在首次打开时才生成，并在切换到桌面后正常显示', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手机按需目录');
  await openArticle(page);
  await expect(page.locator('a.toc-link')).toHaveCount(0);
  await page.getByRole('button', { name: '打开目录', exact: true }).click();
  await expect(page.locator('#toc-popup-content a.toc-link').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('#toc a.toc-link').first()).toBeVisible();
});

test('只有四级标题的目录应用自定义标签和跳过规则', async ({ page, isMobile }) => {
  await page.goto('browser-fixtures/toc-h4/');
  if (isMobile) {
    await expect(page.locator('a.toc-link')).toHaveCount(0);
    await page.getByRole('button', { name: '打开目录' }).click();
  }
  const links = page.locator('a.toc-link');
  await expect(links).toHaveCount(1);
  await expect(links.first()).toHaveText('目录标签');
  await expect(links.first()).toHaveAttribute('aria-current', 'location');
  await links.first().click();
  await expect(page).toHaveURL(url => decodeURIComponent(url.hash) === '#目录与链接');
});


test('文章索引在搜索前不请求全文索引', async ({ page }) => {
  const requested = [];
  page.on('request', request => requested.push(new URL(request.url()).pathname));
  await page.goto('./');
  expect(requested.some(path => /search\.json|simple-jekyll-search|loading-attribute-polyfill|glightbox\.min\.|relativeTime|\.woff2?$/.test(path))).toBe(false);
  await expect(page.locator('meta[name="viewport"]')).not.toHaveAttribute('content', /user-scalable=no/);

  await expect(page.getByRole('button', { name: '搜索', exact: true })).toBeVisible();
  expect(requested.some(path => path.endsWith('/archive-search.min.js'))).toBe(true);
  expect(requested.some(path => path.endsWith('/search.json'))).toBe(false);
});


test('文章灯箱按需加载，图库和 Mermaid 跟随主题切换', async ({ page, isMobile }) => {
  const requested = [];
  page.on('request', request => {
    const file = new URL(request.url()).pathname.match(/\/glightbox\.min\.(css|js)$/)?.[1];
    if (file) requested.push(file);
  });
  const response = await page.goto('browser-fixtures/article-media/');
  expect(response.status()).toBe(200);
  expect(requested).toEqual([]);
  const node = page.locator('.mermaid .node rect').first();
  await expect(node).toBeVisible();
  const lightFill = await node.evaluate(element => getComputedStyle(element).fill);
  const preview = page.locator('img[alt="Preview fixture"]');
  await expect.poll(() => preview.evaluate(image => image.complete && image.naturalWidth)).toBe(192);
  await expect(preview.locator('..')).not.toHaveClass(/blur/);
  const { promise: stylesheetReleased, resolve: releaseStylesheet } = Promise.withResolvers();
  await page.route('**/glightbox.min.css', async route => {
    await stylesheetReleased;
    await route.continue();
  });
  const lightbox = page.locator('.glightbox-container');
  const lightImage = page.locator('a.popup.light');
  try {
    if (isMobile) await lightImage.tap();
    else await lightImage.click();
    await expect.poll(() => [...requested].sort()).toEqual(['css', 'js']);
    await expect(lightbox).toHaveCount(0);
    expect(page.url()).toMatch(/\/browser-fixtures\/article-media\/$/);
  } finally {
    releaseStylesheet();
  }
  await expect(lightbox).toBeVisible();
  await expect(page.locator('.gslide')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.locator('.glightbox-container')).not.toBeVisible();
  await page.getByRole('button', { name: '切换为黑暗模式' }).click();
  await expect(node).not.toHaveCSS('fill', lightFill);
  await page.locator('a.popup.dark').press('Enter');
  await expect(lightbox).toBeVisible();
  await expect(page.locator('.gslide')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(lightbox).not.toBeVisible();
  expect(requested.sort()).toEqual(['css', 'js']);
});

test('灯箱资源加载失败时仍可打开原图', async ({ page }) => {
  await page.route('**/glightbox.min.js', route => route.abort());
  await page.goto('browser-fixtures/article-media/');
  await page.locator('a.popup.light').press('Enter');
  await expect(page).toHaveURL(/\/assets\/img\/avatar-96\.webp$/);
});

test('普通页面的链接图片保留原链接和旧浏览器的懒加载回退', async ({ page }) => {
  await page.addInitScript(() => { delete HTMLImageElement.prototype.loading; });
  const requested = [];
  page.on('request', request => requested.push(new URL(request.url()).pathname));
  const response = await page.goto('browser-fixtures/linked-image/');
  expect(response.status()).toBe(200);
  const image = page.getByRole('img', { name: 'Linked fixture' });
  await expect(image).toHaveAttribute('loading', 'lazy');
  const link = page.getByRole('link', { name: 'Linked fixture' });
  await expect(link).toHaveAttribute('href', /\/about\/$/);
  await expect(link).not.toHaveClass(/\bpopup\b/);
  expect(requested.filter(path => /loading-attribute-polyfill.*\.min\.(css|js)$/.test(path))).toHaveLength(2);
  expect(requested.some(path => /glightbox\.min\./.test(path))).toBe(false);
  await link.click();
  await expect(page).toHaveURL(/\/about\/$/);
});

for (const mode of ['light', 'dark']) {
  test(`text 输入示例自动换行且可以复制，主题 ${mode}`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.emulateMedia({ colorScheme: mode });
    await page.goto('./posts/claude-code-four-working-habits/');
    const blocks = page.locator('article .language-text.highlighter-rouge');
    await expect(blocks).toHaveCount(3);
    await expect(page.locator('article code.language-plaintext.highlighter-rouge').first()).toHaveCSS('border-top-width', '0px');
    await expect(page.locator('html')).toHaveAttribute('data-bs-theme', mode);
    const first = blocks.first();
    await expect(first).toContainText('请检查 @login.ts 中的 handleLogin 函数');
    await expect(first.locator('.rouge-gutter')).toBeHidden();
    await expect(first.locator('.rouge-code pre')).toHaveCSS('white-space', 'pre-wrap');
    expect(await first.locator('.code-header').evaluate(element => getComputedStyle(element, '::before').display)).toBe('block');
    const copy = first.getByRole('button', { name: 'copy', exact: true });
    const expected = await first.locator('.rouge-code').textContent();
    await copy.click();
    await expect(first.locator('i.fa-check')).toBeVisible();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
    // Long file names and URLs must wrap without creating an inner scroll area.
    await first.locator('.rouge-code pre').evaluate(element => element.append('x'.repeat(500)));
    const widths = await first.locator('.highlight').evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth }));
    expect(widths.scroll).toBeLessThanOrEqual(widths.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
    await copy.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(copy).toBeFocused();
    await expect(copy).toHaveCSS('outline-style', 'solid');
    const windowStyle = element => {
      const header = element.querySelector('.code-header');
      const body = element.querySelector('.rouge-code pre');
      const frame = getComputedStyle(element);
      const bar = getComputedStyle(header);
      const lights = getComputedStyle(header, '::before');
      const type = getComputedStyle(body);
      return { radius: frame.borderRadius, background: frame.backgroundColor, border: frame.boxShadow,
        header: bar.display, height: bar.height, columns: bar.gridTemplateColumns,
        lights: [lights.width, lights.height, lights.backgroundColor, lights.boxShadow],
        font: [type.fontFamily, type.fontSize, type.lineHeight] };
    };
    const textStyle = await first.evaluate(windowStyle);
    await page.goto('./posts/write-prompts-like-assigning-tasks-to-an-intern/');
    expect(await page.locator('article .language-markdown').first().evaluate(windowStyle)).toEqual(textStyle);
  });
}

test('代码复制写入剪贴板并显示成功图标', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openArticle(page);
  const header = page.locator('article[data-toc] .code-header').first();
  const code = header.locator('xpath=following-sibling::*').locator('.rouge-code').first();
  const expected = (await code.innerText()).trim();
  await header.getByRole('button', { name: 'copy', exact: true }).click();
  await expect(header.locator('i.fa-check')).toBeVisible();
  await expect(page.getByRole('tooltip')).toHaveText('已复制！');
  await expect.poll(() => page.evaluate(async () => (await navigator.clipboard.readText()).trim())).toBe(expected);
  await expect(header.locator('i.fa-clipboard')).toBeVisible();
});

test('手机目录浮栏出现和隐藏时正文不跳动', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手机目录浮栏');
  await openArticle(page);
  await page.evaluate(() => document.fonts.ready);
  const before = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    heading: document.querySelector('article > .content > h2').getBoundingClientRect().top + scrollY
  }));
  await page.evaluate(() => {
    const trigger = document.getElementById('toc-solo-trigger');
    window.scrollTo({ top: trigger.getBoundingClientRect().bottom + scrollY, behavior: 'instant' });
  });
  await expect(page.locator('#toc-bar')).not.toHaveClass(/invisible/);
  const after = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    heading: document.querySelector('article > .content > h2').getBoundingClientRect().top + scrollY
  }));
  expect(after).toEqual(before);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(page.locator('#toc-bar')).toHaveClass(/invisible/);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(before.height);
});

test('滑过屏外 Markdown 时文章高度保持稳定', async ({ page }) => {
  await page.route('**/posts/write-prompts-like-assigning-tasks-to-an-intern/', async route => {
    const response = await route.fetch();
    const html = await response.text();
    const snippet = html.match(/<div class="language-markdown highlighter-rouge">[\s\S]*?<\/code><\/div><\/div>/)[0];
    const fixture = `${snippet}${snippet}<div style="height:4000px" aria-hidden="true"></div>${snippet}<p id="after-code-fixture">代码块后的正文</p>`;
    await route.fulfill({ response, body: html.replace('<div class="content">', `<div class="content">${fixture}`) });
  });
  await openArticle(page);
  await page.evaluate(() => document.fonts.ready);
  const heights = await page.evaluate(async () => {
    const heights = [document.documentElement.scrollHeight];
    const end = heights[0] - innerHeight;
    for (let y = 0; y <= end; y += 240) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      heights.push(document.documentElement.scrollHeight);
    }
    return heights;
  });
  expect(Math.max(...heights) - Math.min(...heights), '滚动不应触发代码块占位高度替换').toBeLessThanOrEqual(1);
});

test('屏外代码立即排版且可查找、复制、横向滚动和打印', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const needle = 'DEFERRED_CODE_FIND_TARGET';
  await page.route('**/posts/write-prompts-like-assigning-tasks-to-an-intern/', async route => {
    const response = await route.fetch();
    const html = await response.text();
    const snippet = html.match(/<div class="language-markdown highlighter-rouge">[\s\S]*?<\/code><\/div><\/div>/)[0];
    const farSnippet = snippet.replace('language-markdown highlighter-rouge', 'language-javascript highlighter-rouge')
      .replace('<td class="rouge-code"><pre>', `<td class="rouge-code"><pre>${needle}\n${'x'.repeat(500)}\n`);
    const fixture = `${snippet}${snippet}<div style="height:6000px" aria-hidden="true"></div>${farSnippet}`;
    await route.fulfill({ response, body: html.replace('<div class="content">', `<div class="content">${fixture}`) });
  });
  await openArticle(page);
  const blocks = page.locator('article > .content > .highlighter-rouge');
  const first = blocks.nth(0).locator('.highlight');
  const far = blocks.nth(2).locator('.highlight');
  await expect(first).toHaveCSS('content-visibility', 'visible');
  await expect(blocks.nth(1).locator('.highlight')).toHaveCSS('content-visibility', 'visible');
  await expect(far).toHaveCSS('content-visibility', 'visible');
  expect(await page.evaluate(text => window.find(text), needle)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.getSelection().toString())).toBe(needle);
  await expect(far.locator('.rouge-gutter')).toBeVisible();
  expect(await far.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const expected = await far.locator('.rouge-code').textContent();
  await blocks.nth(2).getByRole('button', { name: 'copy', exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
  await page.emulateMedia({ media: 'print' });
  await expect(far).toHaveCSS('content-visibility', 'visible');
});

test('文章日期提示和分享链接复制正常', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openArticle(page);
  const date = page.locator('article time[data-bs-toggle="tooltip"]').first();
  const title = await date.getAttribute('data-bs-title');
  expect(title).toBeTruthy();
  await date.hover();
  await expect(page.getByRole('tooltip')).toHaveText(title);
  await page.mouse.move(0, 0);
  await expect(page.getByRole('tooltip')).not.toBeVisible();
  const copy = page.getByRole('button', { name: 'Copy link', exact: true });
  await copy.hover();
  await expect(page.getByRole('tooltip')).toHaveText(await copy.getAttribute('data-bs-title'));
  await copy.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
  await expect(page.getByRole('tooltip')).toHaveText(await copy.getAttribute('data-title-succeed'));
});

test('键盘可读出日期提示，提示在视口内并可用 Escape 关闭', async ({ page, isMobile }) => {
  await openArticle(page);
  const date = page.locator('article time[data-bs-toggle="tooltip"]').first();
  if (isMobile) {
    await date.tap();
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  }
  await date.evaluate(element => {
    element.blur();
    element.style.cssText = 'position:fixed;left:0;bottom:0;z-index:1050';
    element.setAttribute('aria-describedby', 'existing-description');
  });
  await page.keyboard.press('Tab');
  await date.focus();
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toHaveText(await date.getAttribute('data-bs-title'));
  const id = await tooltip.getAttribute('id');
  await expect(date).toHaveAttribute('aria-describedby', `existing-description ${id}`);
  await expect(tooltip).toHaveClass(/\bbs-tooltip-top\b/);
  await expect(tooltip).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(tooltip).toHaveCount(0);
  await expect(date).toBeFocused();
  await expect(date).toHaveAttribute('aria-describedby', 'existing-description');
});

for (const mode of ['unavailable', 'rejected']) {
  test(`原生写入 ${mode} 时回退复制代码与链接并恢复焦点`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(mode => {
      window.readTestClipboard = navigator.clipboard.readText.bind(navigator.clipboard);
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: mode === 'unavailable' ? undefined : {
          writeText: () => Promise.reject(new Error('Native write rejected'))
        }
      });
    }, mode);
    await openArticle(page);
    const header = page.locator('article .code-header').first();
    const code = header.locator('xpath=following-sibling::*').locator('.rouge-code').first();
    const text = '\tconst 消息 = "你好 <世界>";\n\n  console.log(消息);\n';
    await code.evaluate((element, value) => { element.textContent = value; }, text);
    const button = header.getByRole('button', { name: 'copy', exact: true });
    await button.click();
    await expect(header.locator('i.fa-check')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.readTestClipboard())).toBe(text);
    await expect(button).toBeFocused();
    await expect(page.locator('textarea[aria-hidden="true"]')).toHaveCount(0);

    const share = page.getByRole('button', { name: 'Copy link', exact: true });
    await share.click();
    await expect.poll(() => page.evaluate(() => window.readTestClipboard())).toBe(page.url());
    await expect(share).toBeFocused();
    await expect(page.locator('textarea[aria-hidden="true"]')).toHaveCount(0);
  });
}

test('两种复制方式均失败时显示提示并清理临时输入框', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    document.execCommand = () => false;
  });
  await openArticle(page);
  const header = page.locator('article .code-header').first();
  await header.getByRole('button', { name: 'copy', exact: true }).click();
  await expect(page.getByRole('tooltip')).toHaveText('复制失败，请手动复制');
  await expect(header.locator('i.fa-check')).toHaveCount(0);
  await expect(page.locator('textarea[aria-hidden="true"]')).toHaveCount(0);
});


test('旧归档与专题入口跳转到文章索引', async ({ page, baseURL }) => {
  for (const alias of ['archives/', 'categories/']) {
    await page.goto(alias);
    await expect(page).toHaveURL(baseURL);
    await expect(page.getByRole('button', { name: '按时间', exact: true })).toHaveAttribute('aria-pressed', 'true');
  }

  await openArticle(page);
  await page.locator('.bo-post-taxonomy').getByRole('link', { name: 'AI 使用技巧', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'AI 使用技巧', exact: true })).toBeVisible();
  await expect(page.locator('.bo-archive-list a').first()).toBeVisible();

  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await expect(page.locator('script[src*="archive-search.min.js"]')).toHaveCount(0);
  await page.getByRole('link', { name: '吴博的网络日志' }).click();
  await expect(page).toHaveURL(baseURL);
  await expect(page.getByRole('button', { name: '按时间', exact: true })).toHaveAttribute('aria-pressed', 'true');
});
