/* Native details remain usable without JavaScript. Animate only this local disclosure. */
(() => {
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  document.querySelectorAll('.bo-topic').forEach(topic => {
    const summary = topic.querySelector('summary');
    const panel = topic.querySelector('.bo-topic-panel');
    let expanded = topic.open;
    let animation;
    topic.dataset.topicReady = '';
    topic.classList.toggle('is-expanded', expanded);
    panel.inert = !expanded;

    function finish() {
      topic.open = expanded;
      panel.inert = !expanded;
      topic.classList.toggle('is-expanded', expanded);
      animation?.cancel();
      animation = undefined;
      topic.style.removeProperty('overflow');
    }

    summary.addEventListener('click', event => {
      event.preventDefault();
      const start = topic.getBoundingClientRect().height;
      animation?.cancel();
      expanded = !expanded;
      topic.classList.toggle('is-expanded', expanded);
      panel.inert = !expanded;
      if (!expanded && panel.contains(document.activeElement)) summary.focus();
      if (reducedMotion.matches || typeof topic.animate !== 'function') {
        finish();
        return;
      }
      // Measure the natural open height so long lists and wrapped titles remain correct.
      topic.open = true;
      const end = expanded ? topic.getBoundingClientRect().height : summary.getBoundingClientRect().height;
      topic.style.overflow = 'clip';
      animation = topic.animate([{ height: `${start}px` }, { height: `${end}px` }], {
        duration: expanded ? 280 : 200,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
        fill: 'both'
      });
      animation.onfinish = finish;
    });
    // Native toggles and scripts changing `open` must keep the keyboard state in sync.
    topic.addEventListener('toggle', () => {
      if (!animation) {
        expanded = topic.open;
        panel.inert = !expanded;
        topic.classList.toggle('is-expanded', expanded);
      }
    });
    reducedMotion.addEventListener('change', () => { if (animation) finish(); });
  });
})();
