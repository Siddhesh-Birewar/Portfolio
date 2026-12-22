'use strict';

(() => {
  const id = name => document.getElementById(name);
  const social = id('contact-social');
  const orbit = id('contact-orbit');
  const controls = id('contact-orbit-controls');
  const dots = id('contact-orbit-dots');
  const message = id('contact-social-message');
  const feedback = message.parentElement;
  const retry = id('contact-social-retry');
  const template = id('contact-orbit-card');
  const announcement = document.createElement('span');
  announcement.className = 'orbit-announcement';
  announcement.setAttribute('role', 'status');
  controls.append(announcement);

  const platformMarks = new Map([
    ['github', '<>'], ['instagram', '◎'], ['linkedin', 'in'], ['youtube', '▶'], ['behance', 'Bē']
  ]);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const cards = [];
  let active = 0;
  let pointer = null;
  let suppressClick = false;
  let ripple = null;
  let rippleFrame = 0;

  function stopRipple() {
    cancelAnimationFrame(rippleFrame);
    rippleFrame = 0;
    if (ripple) ripple.style.opacity = '';
    ripple = null;
  }

  function playRipple(card, event) {
    if (reducedMotion.matches || document.hidden) return;
    stopRipple();
    const width = card.offsetWidth, height = card.offsetHeight;
    let x = width / 2, y = height / 2;
    if (event) {
      const bounds = card.getBoundingClientRect();
      x = Math.min(width, Math.max(0, width * (event.clientX - bounds.left) / bounds.width));
      y = Math.min(height, Math.max(0, height * (event.clientY - bounds.top) / bounds.height));
    }
    ripple = card.querySelector('.orbit-card-ripple');
    ripple.style.setProperty('--ripple-x', `${x}px`);
    ripple.style.setProperty('--ripple-y', `${y}px`);
    const reach = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
    const start = performance.now();

    // Match the easing and decay of the hero portrait's ripple.
    function draw(now) {
      const progress = Math.max(0, (now - start) / 1150);
      if (progress >= 1) {
        stopRipple();
        return;
      }
      const radius = reach * Math.sin(progress * Math.PI / 2);
      ripple.style.setProperty('--ripple-radius', `${radius}px`);
      ripple.style.opacity = .26 * Math.min(1, progress * 14) * (1 - progress * progress);
      rippleFrame = requestAnimationFrame(draw);
    }
    rippleFrame = requestAnimationFrame(draw);
  }

  function show(index, moveFocus = false) {
    if (!cards.length) return;
    const previous = active;
    active = (index + cards.length) % cards.length;
    cards.forEach(({ card, dot }, position) => {
      let offset = (position - active + cards.length) % cards.length;
      if (offset > cards.length / 2) offset -= cards.length;
      card.dataset.slot = String(offset);
      card.tabIndex = offset === 0 ? 0 : -1;
      if (offset === 0) card.setAttribute('aria-current', 'true');
      else card.removeAttribute('aria-current');
      dot.setAttribute('aria-current', String(offset === 0));
      dot.tabIndex = offset === 0 ? 0 : -1;
    });
    announcement.textContent = `${cards[active].platform}, ${active + 1} of ${cards.length}`;
    if (moveFocus) cards[active].card.focus({ preventScroll: true });
    else if (active !== previous) playRipple(cards[active].card);
  }

  function mount(links) {
    links.forEach(({ platform, label, url, accent, image }, index) => {
      const card = template.content.firstElementChild.cloneNode(true);
      card.href = url;
      card.dataset.accent = accent;
      card.setAttribute('aria-label', `${platform}, ${label} (opens in a new tab)`);
      card.querySelector('.orbit-card-platform').textContent = platform;
      card.querySelector('.orbit-card-number').textContent = `${index + 1} / ${links.length}`;
      card.querySelector('.orbit-card-label').textContent = label;
      const mark = card.querySelector('.orbit-card-mark');
      mark.textContent = platformMarks.get(platform.toLowerCase()) || [...platform].slice(0, 2).join('').toUpperCase();
      if (/^[0-9a-f]{32}$/.test(image ?? '')) {
        const artwork = mark.parentElement;
        const photo = document.createElement('img');
        photo.alt = '';
        photo.loading = 'lazy';
        photo.decoding = 'async';
        photo.draggable = false;
        photo.addEventListener('error', () => {
          photo.remove();
          artwork.classList.remove('has-image');
          mark.hidden = false;
        }, { once: true });
        mark.hidden = true;
        artwork.classList.add('has-image');
        artwork.append(photo);
        photo.src = `/media/${image}`;
      }
      card.addEventListener('pointerenter', event => {
        if (index === active && event.pointerType !== 'touch') playRipple(card, event);
      });
      card.addEventListener('focus', () => {
        if (index === active && card.matches(':focus-visible')) playRipple(card);
      });
      card.addEventListener('click', event => {
        if (index === active || !event.detail) return;
        event.preventDefault();
        show(index);
      });
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'contact-orbit-dot';
      dot.setAttribute('aria-label', `Show ${platform}, ${label} (${index + 1} of ${links.length})`);
      dot.addEventListener('click', () => show(index));
      cards.push({ card, dot, platform });
      orbit.append(card);
      dots.append(dot);
    });
    show(0);
    orbit.hidden = false;
    controls.hidden = cards.length < 2;
    if (controls.hidden) orbit.tabIndex = -1;
  }

  async function load() {
    const retryFocused = document.activeElement === retry;
    message.textContent = 'Loading social links…';
    retry.disabled = true;
    try {
      let data = window.PORTFOLIO_STATIC_SOCIAL;
      if (!data) {
        const response = await fetch('/api/social-links', {
          credentials: 'omit',
          signal: AbortSignal.timeout(8000)
        });
        if (!response.ok) throw Error('Unable to load social links');
        data = await response.json();
      }
      const { links } = data;
      if (!Array.isArray(links)) throw Error('Invalid social link response');
      retry.hidden = true;
      if (!links.length) {
        message.textContent = 'No social links yet.';
        feedback.classList.add('is-empty');
        if (retryFocused) {
          message.tabIndex = -1;
          message.focus({ preventScroll: true });
        }
        return;
      }
      mount(links);
      message.textContent = '';
      feedback.hidden = true;
      if (retryFocused) cards[active].card.focus({ preventScroll: true });
    } catch {
      message.textContent = 'Social links are unavailable right now.';
      retry.hidden = false;
    } finally {
      retry.disabled = false;
    }
  }

  id('contact-orbit-prev').addEventListener('click', () => show(active - 1));
  id('contact-orbit-next').addEventListener('click', () => show(active + 1));
  social.addEventListener('keydown', event => {
    if (cards.length < 2 || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    if (!orbit.contains(event.target) && !controls.contains(event.target)) return;
    event.preventDefault();
    show(active + (event.key === 'ArrowLeft' ? -1 : 1), event.target.matches('.contact-orbit-card'));
    if (dots.contains(event.target)) cards[active].dot.focus({ preventScroll: true });
  });

  orbit.addEventListener('pointerdown', event => {
    if (cards.length < 2 || !event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  orbit.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer?.id || suppressClick) return;
    const dx = Math.abs(event.clientX - pointer.x), dy = Math.abs(event.clientY - pointer.y);
    if (dx <= 42 || dx <= dy) return;
    suppressClick = true;
    orbit.setPointerCapture(event.pointerId);
    orbit.classList.add('is-dragging');
  });
  function endPointer(event) {
    if (event.pointerId !== pointer?.id) return;
    if (event.type === 'pointerup' && suppressClick) show(active + (event.clientX < pointer.x ? 1 : -1));
    pointer = null;
    orbit.classList.remove('is-dragging');
  }
  orbit.addEventListener('pointerup', endPointer);
  orbit.addEventListener('pointercancel', endPointer);
  orbit.addEventListener('click', event => {
    if (!suppressClick || !event.detail) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClick = false;
  }, true);

  reducedMotion.addEventListener('change', stopRipple);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopRipple(); });
  retry.addEventListener('click', load);
  load();
})();
