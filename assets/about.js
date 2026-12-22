'use strict';

(() => {
  const section = document.getElementById('about');
  const layout = section.querySelector('.about-shell');
  const filters = section.querySelector('.about-filters');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  for (const rail of section.querySelectorAll('[data-about-rail]')) {
    const panel = rail.closest('.about-panel');
    const controls = panel.querySelector('.about-rail-controls');
    if (!controls) continue;

    const progress = panel.querySelector('progress');
    const previous = controls.querySelector('[data-step="-1"]');
    const next = controls.querySelector('[data-step="1"]');

    function update() {
      // Keep focus and state when a filter temporarily hides this rail.
      if (!rail.clientWidth) return;
      const limit = rail.scrollWidth - rail.clientWidth;
      const overflow = limit > 2;
      controls.hidden = progress.hidden = !overflow;
      previous.setAttribute('aria-disabled', String(rail.scrollLeft < 2));
      next.setAttribute('aria-disabled', String(rail.scrollLeft > limit - 2));
      progress.value = overflow ? Math.min(1, (rail.scrollLeft + rail.clientWidth) / rail.scrollWidth) : 0;
      rail.tabIndex = overflow ? 0 : -1;
    }

    controls.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || button.getAttribute('aria-disabled') === 'true') return;
      const step = Number(button.dataset.step);
      const width = rail.clientWidth;
      const offsets = Array.from(rail.children, item => item.offsetLeft);
      const target = rail.scrollLeft + step * width;
      // When a card is peeking into view, include it in the next page.
      const left = step > 0 ? offsets.findLast(x => x <= target + 2) : offsets.find(x => x >= target - 2);
      const limit = rail.scrollWidth - width;
      const destination = left === undefined || Math.abs(left - rail.scrollLeft) < 2
        ? (step > 0 ? limit : 0)
        : left;
      rail.scrollTo({ left: destination, behavior: reduceMotion.matches ? 'instant' : 'smooth' });
    });
    rail.addEventListener('scroll', update, { passive: true });
    new ResizeObserver(update).observe(rail);
    rail.dataset.ready = '';
    update();
  }

  filters.addEventListener('click', event => {
    const button = event.target.closest('[data-about-filter]');
    if (!button || button.getAttribute('aria-pressed') === 'true') return;
    const filter = button.dataset.aboutFilter;
    const active = filter === 'all';
    for (const option of filters.querySelectorAll('button')) {
      option.setAttribute('aria-pressed', String(option === button));
    }

    layout.dataset.aboutView = filter;

    for (const panel of section.querySelectorAll('[data-about-topic]')) {
      panel.hidden = !active && panel.dataset.aboutTopic !== filter;
    }
  });
  filters.hidden = false;
})();
