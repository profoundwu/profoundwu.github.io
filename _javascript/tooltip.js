const triggerSelector = '[data-bs-toggle="tooltip"]';
const margin = 8;
const gap = 6;
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
const orientation = { left: 'start', right: 'end', top: 'top', bottom: 'bottom' };
const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };

export function initTooltips() {
  const bubble = document.createElement('div');
  bubble.id = 'bo-tooltip';
  bubble.setAttribute('role', 'tooltip');
  bubble.style.cssText = 'position:fixed;top:0;left:0;pointer-events:none;max-width:calc(100vw - 16px)';
  bubble.innerHTML = '<div class="tooltip-arrow" style="position:absolute"></div><div class="tooltip-inner"></div>';
  const [arrow, inner] = bubble.children;
  let active;
  let hovered;
  let focused;
  let frame;

  // Keep native titles in the markup as a fallback when JavaScript is disabled.
  for (const trigger of document.querySelectorAll(triggerSelector)) {
    if (trigger.title) {
      trigger.dataset.bsTitle ||= trigger.title;
      trigger.removeAttribute('title');
    }
    if (trigger.matches('time:not([tabindex])')) trigger.tabIndex = 0;
  }

  function describe(trigger, shown) {
    const ids = (trigger.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    const descriptions = ids.filter(id => id !== bubble.id);
    if (shown) descriptions.push(bubble.id);
    if (descriptions.length) trigger.setAttribute('aria-describedby', descriptions.join(' '));
    else trigger.removeAttribute('aria-describedby');
  }

  function hide() {
    if (!active) return;
    describe(active.trigger, false);
    clearTimeout(active.timer);
    active.restore?.();
    active = null;
    bubble.remove();
  }

  function position() {
    if (!active) return;
    const { trigger, preferred } = active;
    const { clientWidth, clientHeight } = document.documentElement;
    const rect = trigger.getBoundingClientRect();
    if (!trigger.isConnected || rect.bottom <= 0 || rect.top >= clientHeight || rect.right <= 0 || rect.left >= clientWidth) {
      hide();
      return;
    }

    const width = bubble.offsetWidth;
    const height = bubble.offsetHeight;
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const room = { top: rect.top, bottom: clientHeight - rect.bottom, left: rect.left, right: clientWidth - rect.right };
    const horizontal = preferred === 'left' || preferred === 'right';
    const alternate = opposite[preferred];
    const size = horizontal ? width : height;
    const side = room[preferred] < size + gap + margin && room[alternate] > room[preferred] ? alternate : preferred;
    const x = horizontal ? (side === 'left' ? rect.left - width - gap : rect.right + gap) : centerX - width / 2;
    const y = horizontal ? centerY - height / 2 : (side === 'top' ? rect.top - height - gap : rect.bottom + gap);
    const left = clamp(x, margin, clientWidth - width - margin);
    const top = clamp(y, margin, clientHeight - height - margin);

    bubble.className = `tooltip bs-tooltip-${orientation[side]} show`;
    bubble.style.transform = `translate(${left}px, ${top}px)`;
    arrow.style.left = horizontal ? '' : `${clamp(centerX - left - arrow.offsetWidth / 2, 0, width - arrow.offsetWidth)}px`;
    arrow.style.top = horizontal ? `${clamp(centerY - top - arrow.offsetHeight / 2, 0, height - arrow.offsetHeight)}px` : '';
  }

  function show(trigger, text, placement) {
    hide();
    active = { trigger, preferred: orientation[placement] ? placement : 'top' };
    bubble.className = 'tooltip';
    inner.textContent = text;
    document.body.append(bubble);
    describe(trigger, true);
    position();
  }

  function updateHint() {
    const trigger = hovered || focused;
    if (active?.timer || active?.trigger === trigger) return;
    const text = trigger?.dataset.bsTitle;
    if (text) show(trigger, text, trigger.dataset.bsPlacement);
    else hide();
  }

  document.addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse') return;
    const trigger = event.target.closest?.(triggerSelector);
    if (trigger && !trigger.contains(event.relatedTarget)) {
      hovered = trigger;
      updateHint();
    }
  });
  document.addEventListener('pointerout', event => {
    if (!hovered?.contains(event.target) || hovered.contains(event.relatedTarget)) return;
    hovered = null;
    updateHint();
  });
  document.addEventListener('focusin', event => {
    const trigger = event.target.closest?.(triggerSelector);
    if (trigger?.matches(':focus-visible')) {
      focused = trigger;
      updateHint();
    }
  });
  document.addEventListener('focusout', event => {
    if (!focused?.contains(event.target) || focused.contains(event.relatedTarget)) return;
    focused = null;
    updateHint();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !active) return;
    hovered = focused = null;
    hide();
  });

  function schedulePosition() {
    if (!active || frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      position();
    });
  }
  window.addEventListener('scroll', schedulePosition, { capture: true, passive: true });
  window.addEventListener('resize', schedulePosition);

  return {
    flash(trigger, text, placement, successIcon) {
      show(trigger, text, placement);
      if (!active) return;
      if (successIcon) {
        const original = successIcon.className;
        successIcon.className = 'fas fa-check';
        active.restore = () => { successIcon.className = original; };
      }
      active.timer = setTimeout(hide, 2000);
    }
  };
}
