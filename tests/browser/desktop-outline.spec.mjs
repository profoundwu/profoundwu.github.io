import { test, expect } from '@playwright/test';

test('桌面大纲常开、无动画并与文章等高吸顶', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌面右侧大纲');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./posts/claude-code-four-working-habits/');
  const outline = page.locator('#toc-wrapper');
  await expect(outline).not.toHaveClass(/invisible/);
  const links = page.locator('#toc a.toc-link');
  expect(await links.count()).toBe(await page.locator('article > .content :is(h2,h3,h4)').count());
  await expect(page.locator('#toc li > ul > li > a.toc-link').first()).toBeVisible();
  await expect(page.locator('#toc .is-collapsed')).toHaveCount(0);
  const geometry = () => page.evaluate(() => {
    const article = document.querySelector('article').getBoundingClientRect();
    const rail = document.getElementById('panel-wrapper').getBoundingClientRect();
    return { heightDifference: Math.abs(article.height - rail.height), topDifference: Math.abs(article.top - rail.top), seam: Math.abs(article.right - rail.left) };
  });
  await expect.poll(async () => (await geometry()).heightDifference).toBeLessThan(1);
  expect((await geometry()).topDifference).toBeLessThan(1);
  expect((await geometry()).seam).toBeLessThan(1);
  await page.evaluate(() => window.scrollTo({ top: 900, behavior: 'instant' }));
  await expect.poll(() => outline.evaluate(e => e.getBoundingClientRect().top)).toBe(33);
  const rule = page.locator('.bo-reading-rule');
  await expect.poll(() => rule.evaluate(e => e.getBoundingClientRect().top)).toBe(0);
  await expect(rule).toHaveCSS('background-color', await page.locator('body').evaluate(e => getComputedStyle(e).backgroundColor));
  await page.evaluate(() => window.scrollBy({ top: 300, behavior: 'instant' }));
  expect(await rule.evaluate(e => e.getBoundingClientRect().bottom)).toBe(33);
  expect(await outline.evaluate(e => e.getBoundingClientRect().top)).toBe(33);
  await expect(links.last()).toBeVisible();
  expect(await outline.evaluate(e => e.getAnimations({ subtree: true }).length)).toBe(0);
  const fragment = await links.last().getAttribute('href');
  await links.last().click();
  await expect(page).toHaveURL(url => decodeURIComponent(url.hash) === decodeURIComponent(fragment));
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#panel-wrapper')).toBeHidden();
  await expect.poll(() => page.locator('#panel-wrapper').evaluate(e => e.style.height)).toBe('');
});

for (const mode of ['light', 'dark']) {
  test(`桌面大纲随正文上下滚动高亮当前章节，主题 ${mode}`, async ({ page, isMobile }) => {
    test.skip(isMobile, '桌面阅读位置高亮');
    await page.emulateMedia({ colorScheme: mode, reducedMotion: 'no-preference' });
    await page.goto('./posts/claude-code-four-working-habits/');
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('#toc-wrapper')).not.toHaveClass(/invisible/);
    const active = page.locator('#toc .is-active-link');
    for (const index of [3, 6, 3]) {
      const id = await page.evaluate(index => {
        const heading = document.querySelectorAll('article > .content :is(h2,h3,h4)')[index];
        window.scrollTo({ top: heading.getBoundingClientRect().top + scrollY - 80, behavior: 'instant' });
        return heading.id;
      }, index);
      await expect(active).toHaveCount(1);
      await expect.poll(() => active.evaluate(a => decodeURIComponent(a.hash).slice(1))).toBe(id);
      expect(await active.evaluate(e => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
      await expect(active).toBeVisible();
      expect(await page.locator('#toc-wrapper').evaluate(e => e.getAnimations({ subtree: true }).length)).toBe(0);
    }
    // Scrolling alone must not replace the reader's URL fragment.
    expect(new URL(page.url()).hash).toBe('');
    await expect(page.locator('#toc .is-collapsed')).toHaveCount(0);
  });
}
