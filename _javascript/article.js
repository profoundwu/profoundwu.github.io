import Tooltip from 'bootstrap/js/src/tooltip.js';
import '../assets/js/toc-navigation.js';

// Delegate date/share hints; child instances are created on first hover/focus.
if (document.querySelector('[data-bs-toggle="tooltip"]')) {
  new Tooltip(document.body, { selector: '[data-bs-toggle="tooltip"]' });
}

const copyTimers = new WeakMap();
function showCopyResult(button, copied) {
  const tooltip = Tooltip.getOrCreateInstance(button, { placement: 'left', trigger: 'manual' });
  const original = button.getAttribute('data-bs-original-title') || button.dataset.bsTitle || '';
  const icon = button.querySelector('i');
  const codeButton = button.matches('.code-header > button');
  const message = copied ? button.dataset.titleSucceed : '复制失败，请手动复制';
  clearTimeout(copyTimers.get(button));
  if (copied && codeButton) icon.className = 'fas fa-check';
  tooltip.setContent({ '.tooltip-inner': message });
  tooltip.show();
  copyTimers.set(button, setTimeout(() => {
    tooltip.hide();
    tooltip.setContent({ '.tooltip-inner': original });
    if (codeButton) icon.className = 'far fa-clipboard';
    copyTimers.delete(button);
  }, 2000));
}

const codeButtons = document.querySelectorAll('.code-header > button');
if (codeButtons.length && typeof ClipboardJS === 'function') {
  const clipboard = new ClipboardJS('.code-header > button', {
    target: button => {
      const block = button.parentElement.nextElementSibling;
      return block.querySelector('.rouge-code') || block.querySelector('code');
    }
  });
  codeButtons.forEach(button => {
    button.addEventListener('mouseleave', () => Tooltip.getInstance(button)?.hide());
  });
  clipboard.on('success', event => {
    event.clearSelection();
    showCopyResult(event.trigger, true);
  });
  clipboard.on('error', event => showCopyResult(event.trigger, false));
}

const copyLink = document.getElementById('copy-link');
copyLink?.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(window.location.href);
    showCopyResult(copyLink, true);
  } catch {
    showCopyResult(copyLink, false);
  }
});

document.querySelectorAll('article img').forEach(image => {
  const finish = () => {
    if (image.complete && image.naturalWidth) {
      image.parentElement.classList.remove(image.hasAttribute('data-lqip') ? 'blur' : 'shimmer');
    }
  };
  image.addEventListener('load', finish);
  if (image.dataset.lqip === 'true' && image.dataset.src) {
    image.src = encodeURI(image.dataset.src);
    image.removeAttribute('data-src');
  }
  finish();
});

if (typeof GLightbox === 'function' && document.querySelector('.popup')) {
  const selector = () => Theme.isDark ? '.popup:not(.light)' : '.popup:not(.dark)';
  let gallery = GLightbox({ selector: selector() });
  window.addEventListener('message', event => {
    if (event.source !== window || event.data?.id !== Theme.eventId) return;
    gallery.destroy();
    gallery = GLightbox({ selector: selector() });
  });
}

if (typeof mermaid !== 'undefined') {
  // Keep source text outside Mermaid's generated SVG for theme changes.
  const diagrams = [...document.querySelectorAll('.language-mermaid')].map(code => {
    const source = code.textContent;
    const diagram = document.createElement('div');
    diagram.className = 'mermaid';
    code.parentElement.hidden = true;
    code.parentElement.after(diagram);
    return { diagram, source };
  });
  const render = () => {
    diagrams.forEach(({ diagram, source }) => {
      diagram.textContent = source;
      diagram.removeAttribute('data-processed');
    });
    mermaid.initialize({ startOnLoad: false, theme: Theme.isDark ? 'dark' : 'default' });
    mermaid.run({ nodes: diagrams.map(item => item.diagram) });
  };
  if (diagrams.length) {
    render();
    window.addEventListener('message', event => {
      if (event.source === window && event.data?.id === Theme.eventId) render();
    });
  }
}
