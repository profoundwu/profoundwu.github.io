/* Own the drawer lifecycle, including focus, instead of Chirpy's visual toggle. */
(() => {
  const sidebar = document.getElementById('sidebar');
  const trigger = document.getElementById('sidebar-trigger');
  const mask = document.getElementById('mask');
  const main = document.getElementById('main-wrapper');
  const closeButton = sidebar?.querySelector('.bo-sidebar-close');
  if (!sidebar || !trigger || !mask || !main || !closeButton) return;

  const mobile = matchMedia('(max-width: 991px)');
  let open = false;

  function setOpen(next, restoreFocus = true) {
    open = next && mobile.matches;
    if (open) {
      sidebar.inert = false;
      sidebar.removeAttribute('aria-hidden');
      main.inert = true;
    } else {
      main.inert = false;
      if (restoreFocus && sidebar.contains(document.activeElement)) {
        const destination = mobile.matches ? trigger : document.querySelector('.bo-header-brand');
        destination?.focus();
      }
      sidebar.inert = true;
      sidebar.setAttribute('aria-hidden', 'true');
    }
    document.body.toggleAttribute('sidebar-display', open);
    sidebar.classList.toggle('z-2', open);
    mask.classList.toggle('d-none', !open);
    trigger.setAttribute('aria-expanded', String(open));
    if (open) closeButton.focus();
  }

  function handleToggle(event) {
    // Stop the theme's click handler from maintaining a second drawer state.
    event.preventDefault();
    event.stopImmediatePropagation();
    setOpen(!open);
  }

  trigger.addEventListener('click', handleToggle, true);
  mask.addEventListener('click', handleToggle, true);
  closeButton.addEventListener('click', () => setOpen(false));
  // Safari may retain :focus-visible when focus moves after a touch.
  // Keep focus in the drawer, but show its ring only for keyboard input.
  document.addEventListener('pointerdown', () => {
    closeButton.setAttribute('data-pointer-focus', '');
  }, true);
  document.addEventListener('keydown', (event) => {
    closeButton.removeAttribute('data-pointer-focus');
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === 'Tab') {
      const links = [...sidebar.querySelectorAll('button, a[href]')].filter(e => e.getClientRects().length && !e.closest('[hidden]'));
      const first = links[0];
      const last = links[links.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  mobile.addEventListener('change', () => setOpen(false));
  setOpen(false, false);
})();
