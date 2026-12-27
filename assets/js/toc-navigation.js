/* Own outline generation, responsive refresh and dialog lifecycle together. */
(() => {
  const panel = document.getElementById('toc-popup-content');
  const dialog = document.getElementById('toc-popup');
  const sidebar = document.getElementById('toc');
  const article = document.querySelector('main > article[data-toc="true"]');
  const content = article?.querySelector(':scope > .content');
  if (!panel || !dialog || !sidebar || !content) return;

  const root = document.documentElement;
  const closeButton = dialog.querySelector('#toc-popup-close');
  let glow;
  let current;
  let restorePendingScroll;
  let closeVersion = 0;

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

  // Scroll locking and closing state are managed together.
  function setScrollLocked(locked) {
    root.classList.toggle('overflow-hidden', locked);
    document.body.classList.toggle('overflow-hidden', locked);
  }

  function isClosing() {
    return dialog.hasAttribute('closing');
  }

  function openPopup() {
    if (dialog.open || isClosing()) return;
    ensureOutline();
    if (!entries.length) return;
    clearHighlight();
    setScrollLocked(true);
    dialog.showModal();
    closeButton?.blur();
    panel.querySelector('li.is-active-li')?.scrollIntoView({ block: 'center' });
  }

  function finishClose() {
    closeVersion++;
    clearHighlight();
    setScrollLocked(false);
    dialog.close();
    dialog.removeAttribute('closing');
  }

  function closePopup() {
    if (!dialog.open || isClosing()) return;
    clearHighlight();
    dialog.setAttribute('closing', '');
    const version = ++closeVersion;
    // A cancelled or absent CSS animation must still complete the close.
    // The version prevents an old animation from closing a reopened dialog.
    Promise.allSettled(dialog.getAnimations().map(animation => animation.finished)).then(() => {
      if (version === closeVersion) finishClose();
    });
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
    finishClose();
    // Native fragment navigation completes before the next animation frame.
    const frame = requestAnimationFrame(restore);
    restorePendingScroll = () => {
      cancelAnimationFrame(frame);
      restore();
    };
  }

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (closeButton?.contains(event.target)) {
      closePopup();
      return;
    }
    if (event.target === dialog) {
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) closePopup();
      return;
    }
    const trigger = event.target.closest('.toc-trigger');
    if (trigger) {
      openPopup();
      return;
    }
    const link = event.target.closest('a.toc-link');
    if (!link || !panel.contains(link) || !dialog.open ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    // Leave native fragment navigation intact after releasing the scroll lock.
    if (!isClosing()) closeBeforeNavigation();
  }, { capture: true });

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closePopup();
  }, { capture: true });
  const desktop = matchMedia('(min-width: 1200px)');
  const rail = document.getElementById('panel-wrapper');
  const readingEdge = document.querySelector('.bo-reading-edge');
  const entries = [];
  let outline;
  let active;
  let offsetsDirty = true;
  let maxScroll;
  let frame;
  let articleHeight;

  const articleSize = new ResizeObserver(([entry]) => {
    articleHeight = entry.borderBoxSize[0].blockSize;
    sizeRail();
    invalidateOffsets();
  });

  function sizeRail() {
    if (desktop.matches) {
      if (!rail || articleHeight === undefined) return;
      rail.style.height = `${articleHeight}px`;
      if (readingEdge) readingEdge.style.height = `${articleHeight + 32}px`;
    } else {
      rail?.style.removeProperty('height');
      readingEdge?.style.removeProperty('height');
    }
  }

  function updateArticleObserver() {
    if (desktop.matches || outline) articleSize.observe(article, { box: 'border-box' });
    sizeRail();
  }

  function list() {
    const element = document.createElement('ul');
    element.className = 'toc-list';
    return element;
  }

  function buildOutline() {
    const parents = [];
    for (const heading of content.querySelectorAll(':is(h2, h3, h4)[id]:not([data-toc-skip])')) {
      if (!heading.id) continue;
      const level = Number(heading.tagName[1]);
      while (parents.length && parents[parents.length - 1].level >= level) parents.pop();
      const parent = parents[parents.length - 1];
      if (parent && !parent.children) parent.children = parent.item.appendChild(list());

      const item = document.createElement('li');
      item.className = 'toc-list-item';
      const link = document.createElement('a');
      link.className = `toc-link node-name--${heading.tagName}`;
      link.href = `#${encodeURIComponent(heading.id)}`;
      link.textContent = heading.dataset.headingLabel || heading.textContent.trim();
      item.append(link);
      (parent?.children || outline).append(item);

      const entry = { heading, level, item, link };
      parents.push(entry);
      entries.push(entry);
    }
  }

  function setActive(entry) {
    if (entry === active) return;
    active?.link.classList.remove('is-active-link');
    active?.link.removeAttribute('aria-current');
    active?.item.classList.remove('is-active-li');
    active = entry;
    entry.link.classList.add('is-active-link');
    entry.link.setAttribute('aria-current', 'location');
    entry.item.classList.add('is-active-li');

    revealActive();
  }

  function revealActive() {
    // Change the outline's own scroll position without moving the reading position.
    if (desktop.matches && sidebar.scrollHeight > sidebar.clientHeight) {
      const viewport = sidebar.getBoundingClientRect();
      const link = active.link.getBoundingClientRect();
      if (link.top < viewport.top) sidebar.scrollTop += link.top - viewport.top;
      else if (link.bottom > viewport.bottom) sidebar.scrollTop += link.bottom - viewport.bottom;
    }
  }

  function updateOutline() {
    if (!entries.length) return;
    const scroll = window.scrollY;
    if (offsetsDirty) {
      for (const entry of entries) entry.top = entry.heading.getBoundingClientRect().top + scroll;
      maxScroll = root.scrollHeight - root.clientHeight;
      offsetsDirty = false;
    }

    // Activate the last heading to cross the reading band below the fixed top rule.
    const readingOffset = desktop.matches ? 130 : 58;
    const readingLine = scroll + readingOffset;
    let entry = entries[0];
    for (const candidate of entries) {
      if (candidate.top <= readingLine) entry = candidate;
    }
    // Headings near the end may never reach the reading band after a fragment jump.
    if (maxScroll > 0 && scroll >= maxScroll - 30) {
      const target = entries.find(candidate => candidate.link.hash === window.location.hash ||
        `#${candidate.heading.id}` === window.location.hash);
      entry = target && target.top > maxScroll + readingOffset ? target : entries[entries.length - 1];
    }
    setActive(entry);
  }

  function scheduleOutline() {
    if (!entries.length || frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      updateOutline();
    });
  }

  function invalidateOffsets() {
    offsetsDirty = true;
    scheduleOutline();
  }

  function mountOutline() {
    (desktop.matches ? sidebar : panel).append(outline);
    offsetsDirty = true;
    const previous = active;
    updateOutline();
    if (active === previous) revealActive();
  }

  function ensureOutline() {
    if (outline) {
      updateOutline();
      return;
    }
    outline = list();
    buildOutline();
    if (!entries.length) return;
    mountOutline();
    updateArticleObserver();
    window.addEventListener('scroll', scheduleOutline, { passive: true });
    window.addEventListener('resize', invalidateOffsets);
    window.addEventListener('hashchange', scheduleOutline);
    article.addEventListener('load', invalidateOffsets, { capture: true });
    document.fonts?.ready.then(invalidateOffsets);
    document.getElementById('toc-wrapper')?.classList.remove('invisible');
  }
  updateArticleObserver();
  // A closed mobile dialog needs no generated links or scroll listeners.
  // On desktop, let the first frame paint before reading heading geometry.
  if (desktop.matches) {
    requestAnimationFrame(() => setTimeout(() => {
      if (desktop.matches) ensureOutline();
    }, 0));
  }
  desktop.addEventListener('change', () => {
    finishClose();
    updateArticleObserver();
    if (entries.length) mountOutline();
    else if (desktop.matches) ensureOutline();
  });
  const soloTrigger = document.getElementById('toc-solo-trigger');
  const bar = document.getElementById('toc-bar');
  if (soloTrigger && bar) {
    new IntersectionObserver(entries => {
      bar.classList.toggle('invisible', entries[0].isIntersecting);
    }, { rootMargin: '-48px 0px 0px 0px' }).observe(soloTrigger);
  }

  panel.addEventListener('pointerover', (event) => {
    if (event.pointerType !== 'touch') highlight(event.target.closest('a.toc-link'));
  });
  panel.addEventListener('pointerleave', clearHighlight);
  panel.addEventListener('focusin', (event) => highlight(event.target.closest('a.toc-link')));
  panel.addEventListener('focusout', (event) => {
    if (!panel.contains(event.relatedTarget)) clearHighlight();
  });

  dialog.addEventListener('close', clearHighlight);
  new ResizeObserver(() => {
    if (current?.isConnected && dialog.open) highlight(current);
  }).observe(panel);
})();
