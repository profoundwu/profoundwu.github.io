/* Article outline enhancements for Chirpy 7.6.
   The theme renders the TOC and handles close controls and responsive changes.
   This module owns safe opening, native chapter navigation and highlight state. */
(() => {
  const panel = document.getElementById('toc-popup-content');
  const dialog = document.getElementById('toc-popup');
  if (!panel || !dialog) return;

  const root = document.documentElement;
  const closeButton = dialog.querySelector('#toc-popup-close');
  let glow;
  let current;
  let restorePendingScroll;

  function clearHighlight() {
    glow?.classList.remove('is-visible');
    current?.classList.remove('bo-toc-hover');
    current = null;
  }

  function highlight(link) {
    if (!dialog.open || !link || !panel.contains(link)) return;
    if (!glow?.isConnected) {
      glow = document.createElement('div');
      glow.className = 'bo-toc-glow';
      glow.setAttribute('aria-hidden', 'true');
      panel.append(glow);
    }
    if (current !== link) {
      current?.classList.remove('bo-toc-hover');
      current = link;
      current.classList.add('bo-toc-hover');
    }
    const item = link.getBoundingClientRect();
    const container = panel.getBoundingClientRect();
    const left = Math.max(8, item.left - container.left + panel.scrollLeft - 4);
    glow.style.width = `${Math.min(item.width + 8, panel.clientWidth - left - 8)}px`;
    glow.style.height = `${item.height}px`;
    glow.style.transform = `translate3d(${left}px, ${item.top - container.top + panel.scrollTop}px, 0)`;
    glow.classList.add('is-visible');
  }

  // Keep Chirpy's private scroll-lock and closing conventions in these helpers.
  function setScrollLocked(locked) {
    root.classList.toggle('overflow-hidden', locked);
    document.body.classList.toggle('overflow-hidden', locked);
  }

  function isClosing() {
    return dialog.hasAttribute('closing');
  }

  function openPopup() {
    if (dialog.open || isClosing()) return;
    clearHighlight();
    setScrollLocked(true);
    dialog.showModal();
    closeButton?.blur();
    // A responsive TOC refresh can temporarily leave no active entry.
    panel.querySelector('li.is-active-li')?.scrollIntoView({ block: 'center' });
  }

  function closeBeforeNavigation() {
    restorePendingScroll?.();
    const behavior = root.style.getPropertyValue('scroll-behavior');
    const priority = root.style.getPropertyPriority('scroll-behavior');
    const restore = () => {
      if (behavior) root.style.setProperty('scroll-behavior', behavior, priority);
      else root.style.removeProperty('scroll-behavior');
      restorePendingScroll = null;
    };
    root.style.setProperty('scroll-behavior', 'auto', 'important');
    clearHighlight();
    setScrollLocked(false);
    dialog.close();
    // Native fragment navigation completes before the next animation frame.
    const frame = requestAnimationFrame(restore);
    restorePendingScroll = () => {
      cancelAnimationFrame(frame);
      restore();
    };
  }

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    const trigger = event.target.closest('.toc-trigger');
    if (trigger) {
      // Avoid the theme's unguarded active-entry lookup when opening.
      event.stopPropagation();
      openPopup();
      return;
    }
    const link = event.target.closest('a.toc-link');
    if (!link || !panel.contains(link) || !dialog.open ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    // Leave the link's default action intact; skip the theme's delayed close.
    event.stopPropagation();
    if (!isClosing()) closeBeforeNavigation();
  }, { capture: true });

  panel.addEventListener('pointerover', (event) => {
    if (event.pointerType !== 'touch') highlight(event.target.closest('a.toc-link'));
  });
  panel.addEventListener('pointerleave', clearHighlight);
  panel.addEventListener('focusin', (event) => highlight(event.target.closest('a.toc-link')));
  panel.addEventListener('focusout', (event) => {
    if (!panel.contains(event.relatedTarget)) clearHighlight();
  });

  // Native dialog state and theme-generated content share one cleanup path.
  const lifecycle = new MutationObserver(() => {
    if (!dialog.open || (current && !panel.contains(current))) clearHighlight();
  });
  lifecycle.observe(dialog, { attributes: true, attributeFilter: ['open'] });
  lifecycle.observe(panel, { childList: true, subtree: true });
  new ResizeObserver(() => {
    if (current?.isConnected && dialog.open) highlight(current);
  }).observe(panel);
})();
