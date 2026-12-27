import { playThemeSound } from './theme-sound.js';

(() => {
  const button = document.getElementById('bo-theme-toggle');
  if (!button) return;
  function sync(mode) {
    const dark = mode === 'dark';
    const label = dark ? '切换为明亮模式' : '切换为黑暗模式';
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(dark));
    button.title = label;
  }
  button.addEventListener('click', event => {
    const mode = BlogTheme.mode === 'dark' ? 'light' : 'dark';
    BlogTheme.set(mode);
    if (event.isTrusted) playThemeSound(mode);
  });
  sync(BlogTheme.mode);
  BlogTheme.subscribe(sync);
})();
