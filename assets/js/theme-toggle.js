/* Use Chirpy's theme state so syntax highlighting and theme-aware widgets stay in sync. */
(() => {
  const button = document.getElementById('bo-theme-toggle');
  if (!button) return;
  const root = document.documentElement;
  function sync() {
    const dark = root.dataset.bsTheme === 'dark';
    const label = dark ? '切换为明亮模式' : '切换为黑暗模式';
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(dark));
    button.title = label;
    const background = getComputedStyle(root).getPropertyValue('--main-bg').trim();
    if (background) {
      document.querySelectorAll('meta[name="theme-color"]').forEach(meta => {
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
  button.addEventListener('click', () => apply(root.dataset.bsTheme === 'dark' ? 'light' : 'dark'));
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-bs-theme'] });
  window.addEventListener('storage', event => {
    if (event.key === 'theme' && (event.newValue === 'light' || event.newValue === 'dark')) {
      apply(event.newValue);
    }
  });
  sync();
})();
