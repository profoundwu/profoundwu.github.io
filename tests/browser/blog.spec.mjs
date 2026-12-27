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

test('首页完成初始化并显示文章入口', async ({ page }) => {
  const response = await page.goto('./');
  expect(response.status()).toBe(200);
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.locator('.bo-post-link').first()).toBeVisible();
  await expect(page.getByRole('button', { name: '切换为黑暗模式' })).toBeVisible();
  await expect(page.locator('#mode-toggle')).toHaveCount(0);
});

test('首页最近文章在标题上方显示分类标签和日期', async ({ page }) => {
  await page.goto('./');
  const card = page.locator('.bo-recent .bo-post-link').filter({ has: page.locator('.bo-post-category') }).first();
  const category = card.locator('.bo-post-category');
  const date = card.locator('time');
  const title = card.getByRole('heading');
  await expect(category).toHaveCSS('border-radius', '999px');
  const categoryBox = await category.boundingBox();
  const dateBox = await date.boundingBox();
  const titleBox = await title.boundingBox();
  expect(categoryBox.x + categoryBox.width).toBeLessThan(dateBox.x);
  expect(dateBox.y + dateBox.height).toBeLessThan(titleBox.y);
});

function trackBannerRequests(page) {
  const requests = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    const file = path.match(/\/assets\/img\/(home-journal-(?:light|dark)(?:-\d+)?\.webp)$/)?.[1];
    if (file) requests.push(file);
  });
  return requests;
}

async function expectBanner(page, mode) {
  const banner = page.locator('.bo-hero picture:not([hidden]) > img.bo-hero-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute('fetchpriority', 'high');
  await expect(banner).not.toHaveAttribute('loading', 'lazy');
  await expect.poll(() => banner.evaluate(img => img.complete && img.naturalWidth > 0 ? img.currentSrc : ''))
    .toMatch(new RegExp(`/assets/img/home-journal-${mode}(?:-\\d+)?\\.webp$`));
  const src = new URL(await banner.evaluate(img => img.currentSrc));
  expect(src.origin).toBe(new URL(page.url()).origin);
  return src.pathname.split('/').pop();
}

test('首页在样式表返回前就请求当前主题横幅', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const requests = trackBannerRequests(page);
  const { promise: stylesheetReleased, resolve: releaseStylesheet } = Promise.withResolvers();
  await page.route(/\/assets\/css\/runtime\/common\.min\.css/, async route => {
    await stylesheetReleased;
    await route.continue();
  });
  const bannerRequest = page.waitForRequest(/\/home-journal-dark(?:-\d+)?\.webp$/, { timeout: 5000 });
  const navigation = page.goto('./', { waitUntil: 'commit' });
  try {
    const [response] = await Promise.all([navigation, bannerRequest]);
    const html = await response.text();
    expect(html.match(/home-journal-light-480\.webp/g)).toHaveLength(1);
    expect(html.match(/home-journal-dark-480\.webp/g)).toHaveLength(1);
  } finally {
    releaseStylesheet();
  }
  expect(requests).toEqual([await expectBanner(page, 'dark')]);
});

for (const mode of ['light', 'dark']) {
  test(`首页横幅首次打开和手动覆盖系统 ${mode} 时只请求当前主题`, async ({ page }) => {
    const otherMode = mode === 'dark' ? 'light' : 'dark';
    await page.emulateMedia({ colorScheme: mode });
    const requests = trackBannerRequests(page);
    await page.goto('./');
    const systemBanner = await expectBanner(page, mode);
    expect(requests).toEqual([systemBanner]);

    const nextImage = new RegExp(`/assets/img/home-journal-${otherMode}(?:-\\d+)?\\.webp$`);
    const { promise: imagePaused, resolve: releaseImage } = Promise.withResolvers();
    await page.route(nextImage, async route => {
      await imagePaused;
      await route.continue();
    }, { times: 1 });
    try {
      const nextRequest = page.waitForRequest(nextImage);
      await page.getByRole('button', { name: mode === 'dark' ? '切换为明亮模式' : '切换为黑暗模式' }).click();
      await nextRequest;
      expect(await expectBanner(page, mode)).toBe(systemBanner);
      expect(await page.locator('html').getAttribute('data-bs-theme')).toBe(mode);
    } finally {
      releaseImage();
    }
    const manualBanner = await expectBanner(page, otherMode);
    await expect(page.locator('html')).toHaveAttribute('data-bs-theme', otherMode);
    expect(requests).toEqual([systemBanner, manualBanner]);

    requests.length = 0;
    await page.reload();
    expect(await expectBanner(page, otherMode)).toBe(manualBanner);
    expect(requests).toEqual([manualBanner]);
  });
}

test('首页横幅跟随未手动覆盖的系统主题变化', async ({ page }) => {
  await page.goto('./');
  await expectBanner(page, 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectBanner(page, 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expectBanner(page, 'light');
});

test.describe('禁用脚本', () => {
  test.use({ javaScriptEnabled: false });

  for (const mode of ['light', 'dark']) {
    test(`首页横幅仍只请求系统 ${mode} 主题图片`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      const requests = trackBannerRequests(page);
      await page.goto('./');
      expect(requests).toEqual([await expectBanner(page, mode)]);
    });
  }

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

test('首页横幅在手机宽度和桌面断点选择合适的尺寸', async ({ browser, baseURL, isMobile }) => {
  test.skip(!isMobile, '手机尺寸和像素密度');
  for (const [width, imageWidth] of [[320, 960], [393, 1320], [767, 1770], [768, null]]) {
    const context = await browser.newContext({ baseURL, viewport: { width, height: 852 }, isMobile: true, deviceScaleFactor: 3 });
    try {
      const page = await context.newPage();
      const requests = trackBannerRequests(page);
      await page.goto('./');
      const file = imageWidth ? `home-journal-light-${imageWidth}.webp` : 'home-journal-light.webp';
      expect(await expectBanner(page, 'light')).toBe(file);
      expect(requests).toEqual([file]);
      const hero = page.locator('.bo-hero');
      if (width < 768) {
        await expect(hero).toHaveCSS('height', '178px');
        await expect(hero.locator('h1')).toBeInViewport();
        await expect(hero.locator('.bo-hero-quote')).toBeInViewport();
      } else {
        await expect(hero.locator('.bo-hero-copy')).toHaveCSS('clip-path', 'inset(50%)');
      }
    } finally {
      await context.close();
    }
  }
});

test('日期在禁用脚本和不同时区时保持构建结果', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, timezoneId: 'Pacific/Honolulu' });
  const page = await context.newPage();
  try {
    await page.goto('./');
    await expect(page.locator('.bo-meta time').first()).toHaveText(/^\d{4}\/\d{2}\/\d{2}$/);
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

test('首页保留手机、平板和桌面的布局间距', async ({ page }) => {
  await page.goto('./');
  for (const [width, padding] of [[390, '20px'], [900, '24px'], [1280, '36px']]) {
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
  // Media and code fixtures below target this article, regardless of publication order.
  const link = page.locator('.bo-post-link[href$="/posts/write-prompts-like-assigning-tasks-to-an-intern/"]');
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

test('手机菜单按钮随主题同步变色', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手机菜单按钮');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./');
  const menu = page.getByRole('button', { name: '打开导航', exact: true });
  await expect(menu).toBeVisible();

  for (const theme of ['dark', 'light']) {
    const { before, immediate, settled } = await menu.evaluate(async (button, theme) => {
      const root = document.documentElement;
      const readColors = () => {
        const style = getComputedStyle(button);
        const icon = getComputedStyle(button.querySelector('i'));
        return [style.backgroundColor, style.borderTopColor, icon.color];
      };
      const before = readColors();
      const immediate = await new Promise(resolve => {
        const observer = new MutationObserver(() => {
          if (root.dataset.bsTheme !== theme) return;
          observer.disconnect();
          resolve(readColors());
        });
        observer.observe(root, { attributeFilter: ['data-bs-theme'] });
        document.getElementById('bo-theme-toggle').click();
      });
      await Promise.all(button.getAnimations().map(animation => animation.finished));
      return { before, immediate, settled: readColors() };
    }, theme);
    expect(settled).not.toEqual(before);
    expect(immediate).toEqual(settled);
  }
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

  test(`${mode} 模式的首页、手机导航和正文配色正确`, async ({ page, isMobile }) => {
    const dark = mode === 'dark';
    await page.emulateMedia({ colorScheme: mode });
    await page.goto('./');
    const background = await page.locator('html').evaluate(element => getComputedStyle(element).getPropertyValue('--main-bg').trim());
    await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', background);
    const hero = page.locator('.bo-hero');
    if (isMobile) {
      await expect(hero).toHaveCSS('background-color', dark ? 'rgb(18, 24, 38)' : 'rgb(255, 255, 255)');
      await expect(hero.locator('h1')).toHaveCSS('color', dark ? 'rgb(245, 248, 255)' : 'rgb(27, 38, 59)');
      expect((await hero.boundingBox()).height).toBeGreaterThanOrEqual(178);
      await expect(hero.locator('h1')).toBeInViewport();
      await page.getByRole('button', { name: '打开导航' }).click();
      await expect(page.locator('#sidebar')).toHaveCSS('background-color', dark ? 'rgb(21, 29, 43)' : 'rgb(247, 249, 255)');
    } else {
      await expect(hero).toHaveCSS('background-color', dark ? 'rgb(25, 31, 42)' : 'rgb(255, 255, 255)');
      await expect(hero.locator('h1')).toHaveCSS('color', dark ? 'rgb(240, 243, 248)' : 'rgb(48, 49, 57)');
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

test('索引首次聚焦才请求，失败可重试且加载期间使用最新查询', async ({ page, isMobile }) => {
  let requests = 0;
  const legacyRequests = [];
  page.on('request', request => {
    if (request.url().includes('simple-jekyll-search')) legacyRequests.push(request.url());
  });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/assets/js/data/search.json', async route => {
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
  expect(legacyRequests).toEqual([]);
  const summary = await page.locator('#search-results article > p').first().innerText();
  expect(summary.length).toBeGreaterThan(0);
  expect(summary.length).toBeLessThanOrEqual(200);
});

test('归档无需日期库且搜索和主题切换正常', async ({ page, isMobile }) => {
  const requested = [];
  page.on('request', request => requested.push(request.url()));
  await page.goto('archives/');
  await expect(page.locator('#archives .bo-archive-date').first()).toBeVisible();
  for (const date of await page.locator('#archives .bo-archive-date').all()) {
    await expect(date).toHaveText(/^\d{4}\/\d{2}\/\d{2}$/);
    expect(await date.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  const dateBox = await page.locator('#archives .bo-archive-date').first().boundingBox();
  const titleBox = await page.locator('#archives li a').first().boundingBox();
  expect(titleBox.x - dateBox.x - dateBox.width).toBeGreaterThanOrEqual(8);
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
  expect(requested.some(path => /search\.json|simple-jekyll-search|loading-attribute-polyfill|glightbox\.min\.|relativeTime|\.woff2?$/.test(path))).toBe(false);
  await expect(page.locator('meta[name="viewport"]')).not.toHaveAttribute('content', /user-scalable=no/);
  const title = await page.locator('.bo-post-link h3').first().innerText();
  if (isMobile) await page.getByRole('button', { name: '打开搜索' }).click();
  await page.getByRole('searchbox', { name: '搜索文章' }).fill(title.slice(0, 8));
  await page.getByRole('button', { name: '重新加载', exact: true }).click();
  await expect(page.locator('#search-results').getByRole('link', { name: title, exact: true })).toBeVisible();
  expect(indexRequests).toBe(2);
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
