'use strict';

(() => {
  const host = document.getElementById('drive-component');
  const template = document.getElementById('drive-template');
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.append(template.content.cloneNode(true));
  const id = name => shadow.getElementById(name);
  const car = id('car'), pose = id('pose'), trail = id('trail');
  const route = id('route'), guide = id('guide'), checkpoint = id('checkpoint');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const tireMarks = Array.from({ length: 5 }, () => trail.appendChild(document.createElement('i')));

  const dimensions = ['x', 'y', 'width'];
  const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
  const mix = (from, to, progress) => from + (to - from) * progress;
  const ease = value => {
    const t = clamp(value);
    return t * t * (3 - 2 * t);
  };
  const px = value => value.toFixed(2) + 'px';
  const spriteWidth = 144;
  const driftSettings = { window: .14, entryBoost: .18, sideSlip: .075, yaw: 12, countersteer: 14 };
  let waypoints = [], turns = [];
  let viewportWidth = 1, viewportHeight = 1, lastScroll = null, lastTime = 0;
  let direction = 1, energy = 0, lastColor = null, guideLeg = -1;

  function plan({ tops, maxScroll, workDistance, achievementDistance, memoriesDistance }) {
    const { home, about, skills, work, achievements, memories, contact } = tops;
    const small = viewportWidth <= 760;
    const H = viewportHeight, W = viewportWidth;
    const nav = document.querySelector('.site-nav');
    const navHeight = nav.offsetHeight;
    const gutter = parseFloat(getComputedStyle(nav).paddingInlineStart) || W * .05;
    const memoriesTitle = document.getElementById('memories-component').shadowRoot.querySelector('.titlebar');
    const rail = Math.min(gutter, parseFloat(getComputedStyle(memoriesTitle).paddingInlineEnd));
    const edgeWidth = Math.max(12, Math.min(rail - 6, 58));
    const choices = {
      left: rail / 2,
      right: W - rail / 2
    };
    const size = (mobile, desktop) => small ? mobile : desktop;
    const yIn = (selector, section, root = document) =>
      root.querySelector(selector).getBoundingClientRect().top -
      document.getElementById(section).getBoundingClientRect().top;
    const heroRoot = document.getElementById('hero-component').shadowRoot;
    const heroBox = document.getElementById('home').getBoundingClientRect();
    const name = heroRoot.getElementById('name');
    const titleRange = document.createRange();
    titleRange.selectNodeContents(name.querySelector('span:last-of-type'));
    const nameBottom = (small ? name.getBoundingClientRect() : titleRange.getBoundingClientRect()).bottom - heroBox.top;
    const portrait = heroRoot.getElementById('portrait').getBoundingClientRect();
    const portraitTop = portrait.top - heroBox.top;
    const heroBand = small ? mix(nameBottom, portraitTop, .45) : Math.max(nameBottom + 38, H * .46);
    const heroWidth = (mobile, desktop) => small ? mobile : Math.min(desktop, (W - portrait.right - 18) * .90);
    const heroX = (fraction, width) => small ? W * fraction :
      clamp(W * fraction, portrait.right + width / 2 + 10, W - width / 2 - 8);
    const skillsHeading = yIn('#skills h2', 'skills');
    const workHeading = yIn('.work-head', 'work-stage');
    const workBand = clamp(mix(navHeight, workHeading, .54), navHeight + 23, navHeight + 102);
    const foot = document.querySelector('.contact-email').getBoundingClientRect();
    const contactTop = document.getElementById('contact').getBoundingClientRect().top;
    const socialTop = yIn('#contact-social', 'contact');
    const contactBand = mix(foot.bottom - contactTop, socialTop, .57);
    const emailLane = W - gutter - foot.right;
    const parkWidth = size(54, 108);
    const parkX = clamp(W * .78, W * .55, W - 10 - parkWidth / 2);
    const parkY = socialTop - (foot.bottom - contactTop) > 35
      ? contactBand
      : emailLane > parkWidth + 16 ? foot.top - contactTop + foot.height / 2 : contactBand - 4;

    const points = [];
    // Scroll offsets anchor the leg to the page. Positions and width are viewport pixels.
    function add(at, x, y, width, label, drift = 0) {
      const scroll = clamp(at, 0, maxScroll);
      if (points.length && scroll <= points.at(-1).scroll) return;
      points.push({ scroll, x, y, width, label, drift });
    }
    function edge(at, side, y, label) {
      add(at, choices[side], y, edgeWidth, label);
    }

    const openingWidth = heroWidth(62, 116), turnWidth = heroWidth(76, 142), pullawayWidth = heroWidth(43, 119);
    add(home, heroX(size(.78, .85), openingWidth), heroBand, openingWidth, 'Hero · portrait flank');
    add(H * size(.09, .16), heroX(size(.66, .78), turnWidth), heroBand + H * size(-.035, .045),
      turnWidth, 'Hero · inward sweep', -1);
    add(H * size(.18, .43), heroX(size(.91, .83), pullawayWidth), heroBand + H * size(-.077, .055),
      pullawayWidth, 'Hero · pull away');
    if (small) {
      const portraitMargin = Math.max(12, W - portrait.right);
      add(H * .26, W - portraitMargin / 2, H * .19, Math.min(edgeWidth, portraitMargin - 3), 'Hero · portrait edge');
      add(about - H * .18, W - portraitMargin / 2, H * .30, Math.min(edgeWidth, portraitMargin - 3), 'Hero → About');
    } else {
      edge(H * .60, 'right', H * .48, 'Hero → About');
    }

    // Use the gap between the About introduction and the panels when it is wide enough.
    const aboutSection = document.getElementById('about');
    const introEnd = aboutSection.querySelector('.about-intro').getBoundingClientRect().bottom -
      aboutSection.getBoundingClientRect().top;
    const detailsStart = aboutSection.querySelector('.about-details')
      ? yIn('.about-details', 'about')
      : introEnd + H * .16;
    const aboutLane = mix(introEnd, detailsStart, .52);
    const crossesAbout = !small && detailsStart - introEnd >= 58;
    let side = 'right';
    if (crossesAbout) {
      const turn = clamp(aboutLane - H * .43, H * .09, H * .28);
      edge(about + turn - H * .07, 'right', aboutLane - turn + H * .07, 'About · entry');
      add(about + turn, W * .77, aboutLane - turn, 83, 'About · between panels');
      add(about + turn + H * .10, W * .44, aboutLane - turn - H * .10, 93, 'About · cross the break');
      edge(about + turn + H * .22, 'left', aboutLane - turn - H * .22, 'About · far margin');
      side = 'left';
    } else if (small && yIn('.about-head', 'about') > navHeight + 60) {
      const opening = yIn('.about-head', 'about') - 28;
      add(about - H * .07, W * .81, opening + H * .07, 53, 'About · above the heading');
      add(about + H * .012, W * .87, opening - H * .012, 39, 'About · turn into the margin');
      edge(about + H * .15, side, navHeight + 38, 'About · outer margin');
    } else {
      edge(about + H * .24, side, H * .46, 'About · outer margin');
    }

    const opposite = edgeName => edgeName === 'left' ? 'right' : 'left';
    const lane = (from, to, progress) => mix(choices[from], choices[to], progress);
    let next = opposite(side);
    const skillsBand = Math.min(navHeight + 100, skillsHeading - H * .16 - 33);
    edge(skills - H * .14, side, Math.max(navHeight + 25, skillsBand), 'About → Skills');
    add(skills - H * .015, lane(side, next, .24), Math.max(navHeight + 27, skillsBand),
      size(52, 87), 'Skills · opening space');
    add(skills + H * .075, lane(side, next, .57), Math.max(navHeight + 29, skillsBand - 12),
      size(68, 111), 'Skills · turn above the grid', side === 'left' ? 1 : -1);
    edge(skills + H * .20, next, Math.max(navHeight + 21, skillsBand - 22), 'Skills · far margin');

    side = next;
    next = opposite(side);
    edge(work - H * .09, side, workBand, 'Skills → Work');
    add(work + workDistance * .08, lane(side, next, .18), workBand, size(63, 105), 'Work · approach');
    add(work + workDistance * .40, lane(side, next, .52), workBand - 10, size(81, 129),
      'Work · bend above the projects', side === 'left' ? 1 : -1);
    add(work + workDistance * .71, lane(side, next, .82), workBand + 3, size(63, 102), 'Work · settle');
    edge(work + workDistance * .94, next, workBand, 'Work · exit margin');

    function gallery(start, distance, section, component, selector, label, finishSide) {
      const galleryRoot = document.getElementById(component).shadowRoot;
      const galleryStage = galleryRoot.querySelector(selector);
      const space = parseFloat(getComputedStyle(galleryStage).marginBlockStart) || 40;
      const middle = yIn(selector, section, galleryRoot) - space / 2;
      const maximum = Math.min(size(68, 86), (space - 10) / .53);
      const far = finishSide || opposite(next);
      edge(start - H * .09, next, middle, 'Approach ' + label);
      add(start + distance * .08, lane(next, opposite(next), .19), middle, maximum * .81, label + ' · entry');
      const center = lane(next, opposite(next), .54);
      add(start + distance * .42, center, middle + 2, maximum, label + ' · above the gallery');
      add(start + distance * .73, lane(far, opposite(far), .18), middle - 2, maximum * .86, label + ' · settle');
      edge(start + distance * .94, far, middle, label + ' · exit margin');
      next = far;
    }
    gallery(achievements, achievementDistance, 'achievement-stage', 'achievement-component', '.stage', 'Achievements');
    gallery(memories, memoriesDistance, 'memories-stage', 'memories-component', '.viewport', 'Memories', 'right');

    const arrival = Math.min(maxScroll, contact);
    const arriveY = clamp(contact + parkY - arrival, navHeight + 30, H * .60);
    edge(arrival - H * .17, 'right', arriveY + H * .17, 'Memories → Contact');
    add(arrival - H * .065, W * .88, arriveY + H * .065, parkWidth * .83, 'Contact · approach');
    add(arrival, parkX, arriveY, parkWidth, 'Contact · beside the email');
    add(maxScroll, parkX - 12, Math.max(navHeight + 24, arriveY - (maxScroll - arrival)), parkWidth * .91,
      'Contact · settle');
    return points;
  }

  function slope(previous, next) {
    // Monotone Hermite tangents keep each lane change inside its waypoints.
    return previous * next <= 0 ? 0 : 2 * previous * next / (previous + next);
  }

  function build(layout) {
    viewportWidth = host.clientWidth;
    viewportHeight = host.clientHeight;
    if (viewportWidth < 1 || viewportHeight < 1) return;
    waypoints = plan(layout);
    for (const [index, point] of waypoints.entries()) {
      point.tangent = dimensions.map(key => {
        const before = waypoints[index - 1], after = waypoints[index + 1];
        if (!before || !after) return 0;
        return slope((point[key] - before[key]) / (point.scroll - before.scroll),
          (after[key] - point[key]) / (after.scroll - point.scroll));
      });
    }
    turns = waypoints.flatMap((point, index) => point.drift ? [{
      scroll: point.scroll, sign: point.drift,
      span: Math.min(viewportHeight * driftSettings.window, (point.scroll - waypoints[index - 1].scroll) * .82,
        (waypoints[index + 1].scroll - point.scroll) * .82)
    }] : []);
    route.setAttribute('viewBox', '0 0 ' + viewportWidth + ' ' + viewportHeight);
    guideLeg = -1;
  }

  function sample(scroll, withDrift = true) {
    const turn = withDrift ? turns.find(point => Math.abs(scroll - point.scroll) < point.span) : null;
    const phase = turn ? (scroll - turn.scroll) / turn.span : 0;
    const grip = turn ? (1 - phase * phase) ** 2 : 0;
    // The forward bias builds on entry and unwinds on exit without reversing progress.
    const travel = clamp(scroll + (turn ? turn.span * driftSettings.entryBoost * grip : 0), waypoints[0].scroll, waypoints.at(-1).scroll);
    let index = 0;
    while (index < waypoints.length - 2 && travel > waypoints[index + 1].scroll) index++;
    const a = waypoints[index], b = waypoints[index + 1] || a;
    const span = Math.max(1, b.scroll - a.scroll);
    const t = clamp((travel - a.scroll) / span), t2 = t * t, t3 = t2 * t;
    const blend = (key, component) => (2 * t3 - 3 * t2 + 1) * a[key] +
      (t3 - 2 * t2 + t) * span * a.tangent[component] +
      (-2 * t3 + 3 * t2) * b[key] + (t3 - t2) * span * b.tangent[component];
    const rateX = (6 * t2 - 6 * t) * (a.x - b.x) / span +
      (3 * t2 - 4 * t + 1) * a.tangent[0] + (3 * t2 - 2 * t) * b.tangent[0];
    const bearing = Math.atan(rateX) * 180 / Math.PI;
    const width = blend('width', 2);
    const skid = turn ? turn.sign * grip : 0;
    const correction = turn ? turn.sign * ease((phase - .08) / .39) * (1 - ease((phase - .52) / .48)) : 0;
    return {
      x: blend('x', 0) + skid * width * driftSettings.sideSlip,
      y: blend('y', 1), width, bearing,
      angle: mix(-4, -9, clamp(width / 140)) + bearing * .14 + skid * driftSettings.yaw - correction * driftSettings.countersteer,
      grip, index
    };
  }

  function paintGuide(point) {
    if (route.classList.contains('hidden') || point.index === guideLeg) return;
    guideLeg = point.index;
    const a = waypoints[point.index], b = waypoints[point.index + 1] || a;
    const positions = Array.from({ length: 21 }, (_, index) => {
      const p = sample(mix(a.scroll, b.scroll, index / 20), false);
      return p.x.toFixed(1) + ' ' + p.y.toFixed(1);
    });
    guide.setAttribute('d', 'M ' + positions.join(' L '));
    checkpoint.setAttribute('x', clamp(b.x, 145, viewportWidth - 145));
    checkpoint.setAttribute('y', Math.max(35, b.y - 28));
    checkpoint.textContent = b.label;
  }

  function paintTrail(scroll, point) {
    trail.hidden = reduce.matches || energy < .025 || point.grip < .045;
    if (trail.hidden) return;
    for (const [index, mark] of tireMarks.entries()) {
      const distance = (index + 1) * 6;
      const behind = sample(scroll - distance * direction);
      const x = behind.x + behind.width * .28;
      const y = behind.y + behind.width * .13 - distance * direction * .52;
      mark.style.transform = 'translate3d(' + px(x) + ',' + px(y) + ',0) rotate(' +
        (behind.angle - 9).toFixed(1) + 'deg) scale(' + (behind.width / spriteWidth * (1 + index * .17)).toFixed(3) + ')';
      mark.style.opacity = (.31 * point.grip * energy * (1 - index / tireMarks.length)).toFixed(3);
    }
  }

  host.layoutDrive = build;
  host.syncScroll = (scroll, color, now) => {
    if (!waypoints.length) return false;
    const delta = lastScroll === null ? 0 : scroll - lastScroll;
    const elapsed = lastTime ? clamp(now - lastTime, 8, 60) : 16;
    if (Math.abs(delta) > .02) direction = Math.sign(delta);
    lastScroll = scroll;
    lastTime = now;
    const p = reduce.matches ? sample(waypoints[0].scroll, false) : sample(scroll);
    if (reduce.matches) p.y -= scroll;
    energy = reduce.matches || p.grip < .045 ? 0 : Math.max(energy * Math.exp(-elapsed / 105), clamp(Math.abs(delta) / elapsed * 2.4));
    car.style.transform = 'translate3d(' + px(p.x) + ',' + px(p.y) + ',0) translate(-50%,-50%) scale(' +
      (p.width / spriteWidth).toFixed(4) + ')';
    pose.style.transform = 'rotate(' + p.angle.toFixed(2) + 'deg) rotateY(' + (p.bearing * .19).toFixed(2) + 'deg)';
    car.style.setProperty('--ground-opacity', (.37 + .30 * clamp(p.width / 130)).toFixed(3));
    car.style.setProperty('--lamp-strength', ease((p.width - 40) / 68).toFixed(3));
    if (lastColor !== color) {
      const light = color[0] * .2126 + color[1] * .7152 + color[2] * .0722;
      host.style.setProperty('--headlights', (1 - ease((light - 23) / 103)).toFixed(3));
      host.style.setProperty('--guide', light > 145 ? '#343d34' : '#a5b59a');
      lastColor = color;
    }
    paintGuide(p);
    paintTrail(scroll, p);
    return energy >= .025;
  };
  host.showRoute = enabled => {
    route.classList.toggle('hidden', !enabled);
    guideLeg = -1;
    if (enabled && waypoints.length) paintGuide(sample(lastScroll ?? 0));
  };
})();
