import '../assets/js/theme-toggle.js';
import '../assets/js/sidebar-navigation.js';

// Search results and the mobile search field share the same visibility state.
(() => {
  const input = document.getElementById('search-input');
  const search = document.getElementById('search');
  const trigger = document.getElementById('search-trigger');
  const cancel = document.getElementById('search-cancel');
  const results = document.getElementById('search-result-wrapper');
  if (!input || !search || !trigger || !cancel || !results) return;
  const hints = document.getElementById('search-hints');
  const rows = document.querySelectorAll('.bo-content-row, .bo-footer-row');
  const controls = [trigger, document.getElementById('sidebar-trigger'), document.getElementById('topbar-title')];
  const mobile = matchMedia('(max-width: 991px)');
  let expanded = false;

  function render() {
    const querying = input.value.length > 0;
    const visible = expanded || querying;
    controls.forEach(control => control?.classList.toggle('d-none', expanded));
    search.classList.toggle('d-flex', expanded);
    cancel.classList.toggle('d-block', expanded);
    results.classList.toggle('d-none', !visible);
    rows.forEach(row => row.classList.toggle('d-none', visible));
    hints?.classList.toggle('d-none', querying);
  }

  trigger.addEventListener('click', () => {
    expanded = true;
    render();
    input.focus();
  });
  cancel.addEventListener('click', () => {
    expanded = false;
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    render();
    trigger.focus();
  });
  input.addEventListener('input', render);
  input.addEventListener('focus', () => search.classList.add('input-focus'));
  input.addEventListener('blur', () => search.classList.remove('input-focus'));
  mobile.addEventListener('change', () => {
    expanded = false;
    render();
  });
})();

// Dates retain the theme's formatting and tooltip text without its page bundle.
if (typeof dayjs === 'function' && window.dayjs_plugin_localizedFormat) {
  dayjs.locale(document.documentElement.lang.slice(0, 2));
  dayjs.extend(window.dayjs_plugin_localizedFormat);
  document.querySelectorAll('[data-ts]').forEach(element => {
    const date = dayjs.unix(Number(element.dataset.ts));
    element.textContent = date.format(element.dataset.df);
    if (element.dataset.bsToggle === 'tooltip') element.dataset.bsTitle = date.format('llll');
    element.removeAttribute('data-ts');
    element.removeAttribute('data-df');
  });
}

const backToTop = document.getElementById('back-to-top');
const scrollSentinel = document.getElementById('scroll-top-sentinel');
if (backToTop && scrollSentinel) {
  // The browser reports the 50px boundary after layout; no initial scroll read
  // or handler on every scroll is needed, including restored scroll positions.
  new IntersectionObserver(([entry]) => {
    backToTop.classList.toggle('show', entry.boundingClientRect.top < 0);
  }).observe(scrollSentinel);
  backToTop.addEventListener('click', () => window.scrollTo({ top: 0 }));
}
