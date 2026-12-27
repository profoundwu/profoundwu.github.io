import '../assets/js/toc-navigation.js';
import { copyText } from './clipboard.js';
import { initLightbox } from './lightbox.js';
import { initTooltips } from './tooltip.js';

const tooltips = initTooltips();
function showCopyResult(button, copied) {
  const message = copied ? button.dataset.titleSucceed : '复制失败，请手动复制';
  const successIcon = copied && button.matches('.code-header > button') ? button.querySelector('i') : null;
  tooltips.flash(button, message, button.dataset.bsPlacement || 'left', successIcon);
}

const codeButtons = document.querySelectorAll('.code-header > button');
codeButtons.forEach(button => {
  button.addEventListener('click', async () => {
    const block = button.parentElement.nextElementSibling;
    const code = block?.querySelector('.rouge-code') || block?.querySelector('code');
    const copied = code ? await copyText(code.textContent) : false;
    showCopyResult(button, copied);
  });
});

const copyLink = document.getElementById('copy-link');
copyLink?.addEventListener('click', async () => {
  showCopyResult(copyLink, await copyText(window.location.href));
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

initLightbox(document.currentScript.dataset);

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
    mermaid.initialize({ startOnLoad: false, theme: BlogTheme.mode === 'dark' ? 'dark' : 'default' });
    mermaid.run({ nodes: diagrams.map(item => item.diagram) });
  };
  if (diagrams.length) {
    render();
    BlogTheme.subscribe(render);
  }
}
