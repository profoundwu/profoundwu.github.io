import '../assets/js/theme-toggle.js';
import '../assets/js/sidebar-navigation.js';
import { initializeSearch } from './search.js';

initializeSearch();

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
