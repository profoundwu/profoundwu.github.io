import { defineConfig } from '@playwright/test';

const prefix = (process.env.E2E_BASE_PATH || '').split('/').filter(Boolean).join('/');
const basePath = prefix ? `/${prefix}` : '';
const baseURL = `http://127.0.0.1:4173${basePath}/`;

export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  workers: 2,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    browserName: 'chromium',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    launchOptions: process.env.E2E_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.E2E_CHROMIUM_EXECUTABLE_PATH }
      : {},
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 900 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    {
      name: 'webkit-mobile',
      grep: /正文链接|文章列表可正常浏览|专题列表|全文搜索|主题音效|站点导航和订阅入口/,
      use: { browserName: 'webkit', launchOptions: {}, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
    }
  ],
  webServer: {
    command: 'node tools/serve-test-site.mjs',
    url: baseURL,
    env: { E2E_BASE_PATH: basePath },
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 3000 }
  }
});
