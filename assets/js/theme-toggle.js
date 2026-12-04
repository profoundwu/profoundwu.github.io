import { playThemeSound } from './theme-sound.js';

/* Use Chirpy's theme state so syntax highlighting and theme-aware widgets stay in sync. */
(() => {
  const button = document.getElementById('bo-theme-toggle');
  if (!button) return;
  const root = document.documentElement;
  // Keep the original palette before manual overrides update both media tags.
  // Reading these attributes avoids flushing the entire page's computed style.
  const themeColors = [...document.querySelectorAll('meta[name="theme-color"]')];
  const backgrounds = Object.fromEntries(themeColors.map(meta => [
    meta.media.includes('dark') ? 'dark' : 'light', meta.content
  ]));
  function sync() {
    const dark = root.dataset.bsTheme === 'dark';
    const label = dark ? '切换为明亮模式' : '切换为黑暗模式';
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(dark));
    button.title = label;
    const background = backgrounds[dark ? 'dark' : 'light'];
    if (background) {
      themeColors.forEach(meta => {
        meta.content = background;
      });
    }
  }
  function apply(mode) {
    try {
      Theme.update(mode);
    } catch {
      root.dataset.bsTheme = mode;
      try { localStorage.setItem('theme', mode); } catch { /* Switching still works without storage. */ }
    }
    sync();
  }
  button.addEventListener('click', event => {
    const mode = root.dataset.bsTheme === 'dark' ? 'light' : 'dark';
    apply(mode);
    if (event.isTrusted) playThemeSound(mode);
  });
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-bs-theme'] });
  window.addEventListener('storage', event => {
    if (event.key === 'theme' && (event.newValue === 'light' || event.newValue === 'dark')) {
      apply(event.newValue);
    }
  });
  sync();
})();
