function loadOnce(createAsset, isLoaded) {
  let loading;
  return () => {
    if (loading) return loading;
    if (isLoaded()) return Promise.resolve();
    loading = new Promise((resolve, reject) => {
      const asset = createAsset();
      asset.onload = resolve;
      asset.onerror = () => {
        asset.remove();
        reject(new Error('Could not load a lightbox asset'));
      };
      document.head.append(asset);
    }).catch(error => {
      loading = null;
      throw error;
    });
    return loading;
  };
}

export function initLightbox({ lightboxCss, lightboxJs }) {
  if (!lightboxCss || !lightboxJs) return;

  const stylesheetUrl = new URL(lightboxCss, document.baseURI).href;
  const loadStylesheet = loadOnce(() => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = stylesheetUrl;
    return link;
  }, () => [...document.styleSheets].some(sheet => sheet.href === stylesheetUrl));
  const loadScript = loadOnce(() => {
    const script = document.createElement('script');
    script.src = lightboxJs;
    return script;
  }, () => typeof window.GLightbox === 'function');

  const selector = () => BlogTheme.mode === 'dark' ? 'a.popup:not(.light)' : 'a.popup:not(.dark)';
  let gallery;
  let preparing;
  let pendingLink;

  function refreshGallery() {
    gallery?.destroy();
    gallery = window.GLightbox({ selector: selector() });
  }

  function prepare() {
    preparing ??= Promise.all([loadStylesheet(), loadScript()]).then(() => {
      refreshGallery();
      BlogTheme.subscribe(refreshGallery);
      document.removeEventListener('pointerover', warmUp);
      document.removeEventListener('focusin', warmUp);
      document.removeEventListener('click', openFirstImage);
    }).catch(error => {
      preparing = null;
      throw error;
    });
    return preparing;
  }

  function warmUp(event) {
    if (event.type === 'pointerover' && event.pointerType !== 'mouse') return;
    if (event.target.closest?.(selector())) prepare().catch(() => {});
  }

  async function openFirstImage(event) {
    const link = event.target.closest?.(selector());
    if (!link || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    pendingLink = link;

    try {
      await prepare();
    } catch {
      if (pendingLink) window.location.assign(pendingLink.href);
      pendingLink = null;
      return;
    }

    /* Use the latest click and the theme that is active when loading finishes. */
    if (pendingLink?.matches(selector())) gallery.open(pendingLink);
    pendingLink = null;
  }

  document.addEventListener('pointerover', warmUp);
  document.addEventListener('focusin', warmUp);
  document.addEventListener('click', openFirstImage);
}
