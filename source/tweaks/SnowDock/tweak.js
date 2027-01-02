// SnowDock 1.0 — snow on top of the Dock. Swipe along it to roll snowballs, pick them up and throw them.
//
// How it works:
//  * A strip of thin snow columns sits on the Dock's top edge. It slowly grows back, and real flakes keep falling on it.
//  * Swipe sideways through the snow: it is carved away and rolls up into a snowball that grows while you drag.
//  * Touch a snowball to pick it up. Drag it around and let go to throw it. A quick tap makes it hop.
//  * Balls bounce off the screen edges and land on the Dock and on the tops of app icons.
//  * A hard hit splatters the ball into flakes and the snow returns. Two slow balls merge into a bigger one.
//
// Preferences (all optional): balls 10 (1-40), scale 100 (50-200), power 100 (30-250), regrow 25 s (4-180),
// flakes 18 (0-80), falling on/off (the falling-snow visual only: off = much lighter), splat on/off, merge on/off, band 18 (10-40, height in pt of the swipe zone above the Dock).
(() => {
  const FPS = 60, COL = 5, GRAV = 1900;

  // ---------- small helpers ----------
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const has = (o, sel) => !!o && !!o.call('respondsToSelector:', sel);
  const same = (a, b) => !!a && !!b && (a === b || !!a.isEqual_(b));
  const rect = a => Array.isArray(a) && a.length === 4 && a.every(Number.isFinite) && a[2] > 0 && a[3] > 0;
  const read = (o, sel) => { try { return has(o, sel) ? o.call(sel) : null; } catch (_) { return null; } };
  const klass = name => { try { return cls(name); } catch (_) { return null; } };
  const random = Math.random;
  const between = (a, b) => a + random() * (b - a);

  // ---------- global state ----------
  let enabled = true, config = null, overlay = null, host = null, pager = null, area = null;
  let running = false, stopTick = null, stopProbe = null, lastError = '', failures = 0, ready = false;
  let dock = null, dockAt = -Infinity, dockSeen = -Infinity, pageMoving = false, pageAt = -Infinity, dockHidden = false;
  let snow = null, balls = [], bits = [], flakes = [], ledges = [], scan = null, scanAt = -Infinity;
  let touch = null, lastT = 0, frame = 0, flakesDirty = true, snowAt = 0;

  // ---------- settings ----------
  function text(key) { const v = pref(key); return v == null ? '' : String(v).trim(); }
  function number(key, fallback, min, max) {
    const raw = text(key), n = raw === '' ? fallback : Number(raw);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  }
  function flag(key) { const v = text(key); return v ? !/^(false|0|no|off)$/i.test(v) : true; }
  function readSettings() {
    return {
      balls: Math.round(number('balls', 10, 1, 40)), scale: number('scale', 100, 50, 200), power: number('power', 100, 30, 250),
      regrow: number('regrow', 25, 4, 180), flakes: Math.round(number('flakes', 18, 0, 80)), band: number('band', 18, 10, 40),
      falling: flag('falling'), splat: flag('splat'), merge: flag('merge')
    };
  }
  const SETTING_KEYS = ['balls', 'scale', 'power', 'regrow', 'flakes', 'band', 'falling', 'splat', 'merge'];
  function applySettings(next) {
    next = next || readSettings();
    const old = config;
    if (old && SETTING_KEYS.every(k => old[k] === next[k])) return false;
    config = next;
    if (!old) return true;
    if (old.flakes !== next.flakes || old.falling !== next.falling) flakesDirty = true;
    while (balls.length > config.balls) dropOldest();
    return true;
  }
  let prefAt = -Infinity;
  function refreshSettings() {
    const t = Date.now();
    if (t - prefAt < 250) return;
    prefAt = t;
    applySettings();
  }
  const maxRadius = () => 26 * config.scale / 100;
  const minRadius = () => 6 * config.scale / 100;

  // ---------- colours ----------
  const rgb = (r, g, b, a = 1) => cls('UIColor').colorWithRed_green_blue_alpha_(r, g, b, a);
  function dot(frame, color) {
    const v = cls('UIView').alloc().initWithFrame_(frame);
    v.setBackgroundColor_(color);
    v.setUserInteractionEnabled_(false);
    v.layer().setCornerRadius_(Math.min(frame[2], frame[3]) / 2);
    return v;
  }

  // ---------- views lookup ----------
  function list(type, limit) {
    try {
      const found = views(type);
      if (Array.isArray(found)) return found.slice(0, limit);
      const n = Math.min(limit, Number(read(found, 'count')) || 0);
      return Array.from({ length: n }, (_, i) => found.objectAtIndex_(i));
    } catch (_) { return []; }
  }
  function visible(view) {
    for (let v = view, depth = 0; v && depth < 24; depth++) {
      if ((has(v, 'isHidden') && v.isHidden()) || (has(v, 'alpha') && Number(v.alpha()) <= 0.01)) return false;
      v = has(v, 'superview') ? v.superview() : null;
    }
    return true;
  }
  function inOverlay(view) {
    try {
      const b = view.bounds();
      if (!rect(b)) return null;
      const r = overlay.call('convertRect:fromView:', b, view);
      return rect(r) && r[0] + r[2] / 2 >= area[0] && r[0] + r[2] / 2 <= area[0] + area[2] && r[1] >= area[1] && r[1] < area[1] + area[3] ? { r, b } : null;
    } catch (_) { return null; }
  }

  // ---------- Dock ----------
  function dockRadius(v, b) {
    if (b[2] >= area[2] - 2) return 0; // a full-width Dock has square corners
    for (const o of [v, read(v, 'backgroundView'), read(v, '_backgroundView')]) {
      try { const n = Number(o && o.layer().cornerRadius()); if (n > 4 && n < b[3]) return Math.min(n, b[2] / 2); } catch (_) {}
    }
    return Math.min(clamp(b[3] * 0.34, 16, 40), b[2] / 2);
  }
  // How far the Dock's rounded top edge drops below its flat top at x.
  function dockOff(x) {
    const R = dock.radius;
    if (R <= 0) return 0;
    const dx = Math.min(x - dock.left, dock.right - x);
    if (dx >= R) return 0;
    if (dx <= 0) return R;
    const k = R - dx;
    return R - Math.sqrt(R * R - k * k);
  }
  const onDock = x => x >= dock.left && x <= dock.right;
  const floorAt = x => dock.top + dockOff(clamp(x, dock.left, dock.right)) + 3;
  function findDock() {
    const t = Date.now();
    if (t - dockAt < 1000) return dock;
    dockAt = t;
    let found = null;
    for (const type of ['SBDockView', 'SBFloatingDockView']) {
      for (const v of list(type, 6)) {
        try {
          if (!same(v.window(), host.window()) || !visible(v)) continue;
          const b = overlay.call('convertRect:fromView:', v.bounds(), v);
          if (!rect(b) || b[1] < area[1] + area[3] * 0.5 || b[1] >= area[1] + area[3] || b[2] < 48) continue;
          found = { view: v, top: b[1], left: b[0], right: b[0] + b[2], radius: dockRadius(v, b) };
          break;
        } catch (_) {}
      }
      if (found) break;
    }
    if (found) { dock = found; dockSeen = t; }
    else if (t - dockSeen > 1200) dock = null; // tolerate a short glitch during page swipes
    return dock;
  }

  // ---------- snow strip ----------
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const colAt = x => clamp(Math.floor((x - snow.left) / snow.w), 0, snow.cols.length - 1);
  function clearSnow() {
    if (snow) for (const c of snow.cols) { c.back.removeFromSuperview(); c.front.removeFromSuperview(); }
    snow = null;
  }
  // Snow covers the whole Dock edge and follows its rounded corners. Each column has a blue shade layer under a white one.
  function ensureSnow() {
    const key = [dock.left, dock.right, dock.top, dock.radius].map(Math.round).join();
    if (snow && snow.key === key) return;
    const old = snow ? snow.cols.map(c => c.h) : null;
    clearSnow();
    const width = dock.right - dock.left, n = Math.max(6, Math.round(width / COL)), w = width / n, R = dock.radius;
    snow = { key, left: dock.left, right: dock.right, top: dock.top, w, cols: [] };
    const radius = (w + 3) / 2;
    for (let i = 0; i < n; i++) {
      const x = dock.left + i * w, cx = x + w / 2, dx = Math.min(cx - dock.left, dock.right - cx);
      const taper = R > 0 && dx < R ? 0.4 + 0.6 * smooth(dx / R) : 1;
      const base = clamp((7 + 3 * Math.sin(i * 0.37) + 2 * Math.sin(i * 0.91 + 1.3) + (random() - 0.5) * 1.4) * taper, 2.5, 12);
      const h = old && old.length === n ? old[i] : base;
      const back = dot([x - 1.5, 0, w + 3, 20], rgb(0.76, 0.85, 0.96));
      const front = dot([x - 1.5, 0, w + 3, 20], rgb(0.95 + random() * 0.05, 0.98, 1));
      back.layer().setCornerRadius_(radius); front.layer().setCornerRadius_(radius);
      snow.cols.push({ back, front, h, base, shown: -1, x, off: dockOff(cx) });
    }
    for (const c of snow.cols) overlay.addSubview_(c.back);
    for (const c of snow.cols) overlay.addSubview_(c.front);
    for (const b of balls) overlay.bringSubviewToFront_(b.view);
    for (const b of bits) overlay.bringSubviewToFront_(b.view);
    flakesDirty = true;
  }
  function renderSnow(dt) {
    if (!snow) return;
    const up = 1 / config.regrow * dt, w = snow.w;
    for (const c of snow.cols) {
      if (c.h < c.base) c.h = Math.min(c.base, c.h + c.base * up);
      else if (c.h > c.base) c.h = Math.max(c.base, c.h - 0.6 * dt);
      const q = Math.round(c.h * 2);
      if (q === c.shown) continue;
      c.shown = q;
      if (c.h < 0.5) { c.back.setHidden_(true); c.front.setHidden_(true); continue; }
      c.back.setHidden_(false); c.front.setHidden_(false);
      const y = snow.top + c.off - c.h;
      c.back.setFrame_([c.x - 1.5, y, w + 3, c.h + 7]);
      c.front.setFrame_([c.x - 1.5, y, w + 3, Math.max(1, c.h - 1.5)]);
    }
  }
  // Removes snow around x. Returns the amount of snow taken.
  function carve(x) {
    const R = 15;
    let got = 0;
    for (let i = colAt(x - R); i <= colAt(x + R); i++) {
      const c = snow.cols[i], w = 1 - Math.abs(snow.left + (i + 0.5) * snow.w - x) / R;
      if (w <= 0 || c.h <= 0.3) continue;
      const take = c.h * 0.7 * w;
      c.h -= take; got += take * snow.w;
    }
    return got;
  }
  function addSnow(x, r) {
    if (!snow) return;
    const reach = r * 1.3;
    for (let i = colAt(x - reach); i <= colAt(x + reach); i++) {
      const c = snow.cols[i], w = 1 - Math.abs(snow.left + (i + 0.5) * snow.w - x) / reach;
      if (w > 0) c.h = Math.min(16, c.h + r * 0.6 * w);
    }
  }
  const inBand = p => {
    if (!snow || p[0] < snow.left || p[0] > snow.right) return false;
    const f = floorAt(p[0]);
    return p[1] >= f - 3 - config.band && p[1] <= f + 8;
  };

  // ---------- snowballs ----------
  const SPOTS = [[0.52, 0.3, 0.3], [0.22, 0.62, 0.24], [0.66, 0.66, 0.2], [0.35, 0.2, 0.16], [0.78, 0.4, 0.18], [0.45, 0.8, 0.2], [0.12, 0.38, 0.14]];
  function layoutBall(b) {
    const r = b.r, d = 2 * r;
    b.view.setBounds_([0, 0, d, d]);
    b.body.setFrame_([0, 0, d, d]); b.body.layer().setCornerRadius_(r);
    b.mid.setFrame_([-r * 0.14, -r * 0.18, d, d]); b.mid.layer().setCornerRadius_(r);
    b.hl.setFrame_([r * 0.16, r * 0.12, r * 0.9, r * 0.9]); b.hl.layer().setCornerRadius_(r * 0.45);
    b.spin.setFrame_([0, 0, d, d]);
    b.specks.forEach((s, i) => {
      const [x, y, k] = SPOTS[i];
      s.setFrame_([d * x, d * y, r * k, r * k]);
      s.layer().setCornerRadius_(r * k / 2);
    });
    b.key = '';
  }
  // A ball is a shaded sphere: blue base, lit white body, soft highlight, and clumps that turn as it rolls.
  function addBall(x, y, r) {
    while (balls.length >= config.balls) dropOldest();
    const d = 2 * r;
    const view = cls('UIView').alloc().initWithFrame_([0, 0, d, d]);
    view.setUserInteractionEnabled_(false);
    try { const l = view.layer(); l.setShadowOpacity_(0.3); l.setShadowRadius_(3); l.setShadowOffset_([0, 2]); } catch (_) {}
    const body = dot([0, 0, d, d], rgb(0.72, 0.82, 0.95));
    body.setClipsToBounds_(true);
    const mid = dot([0, 0, d, d], rgb(0.9, 0.95, 1));
    const spin = cls('UIView').alloc().initWithFrame_([0, 0, d, d]);
    spin.setUserInteractionEnabled_(false);
    const specks = SPOTS.map((_, i) => dot([0, 0, 4, 4], i % 3 === 0 ? rgb(1, 1, 1, 0.9) : rgb(0.7, 0.8, 0.94, 0.7)));
    specks.forEach(s => spin.addSubview_(s));
    const hl = dot([0, 0, d, d], rgb(1, 1, 1, 0.85));
    body.addSubview_(mid); body.addSubview_(spin); body.addSubview_(hl);
    view.addSubview_(body);
    overlay.addSubview_(view);
    const b = { view, body, mid, hl, spin, specks, x, y, r, vx: 0, vy: 0, rot: 0, rest: false, state: 'fly', key: '' };
    layoutBall(b);
    view.setCenter_([x, y]);
    balls.push(b);
    return b;
  }
  function removeBall(b) {
    const i = balls.indexOf(b);
    if (i >= 0) balls.splice(i, 1);
    b.view.removeFromSuperview();
    if (touch && touch.ball === b) touch = null;
  }
  function dropOldest() {
    const b = balls.find(o => o.state !== 'grab' && o.state !== 'roll') || balls[0];
    if (!b) return;
    if (b.state === 'grab' || b.state === 'roll') removeBall(b); else splat(b);
  }
  function spawnBits(x, y, r) {
    const n = Math.min(12, Math.round(6 + r / 4));
    for (let i = 0; i < n && bits.length < 70; i++) {
      const a = -Math.PI * between(0.1, 0.9), sp = between(150, 420), s = between(2, 4.2);
      const view = dot([0, 0, s, s], rgb(1, 1, 1, 0.95));
      view.setCenter_([x, y]);
      overlay.addSubview_(view);
      bits.push({ view, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, age: 0, life: between(0.45, 0.85) });
    }
  }
  function splat(b) {
    spawnBits(b.x, b.y + b.r * 0.5, b.r);
    addSnow(b.x, b.r);
    removeBall(b);
  }
  function support(b) {
    const bottom = b.y + b.r;
    if (!pageMoving) {
      for (const l of ledges) {
        if (b.x > l[0] - b.r * 0.35 && b.x < l[0] + l[2] + b.r * 0.35 && Math.abs(bottom - (l[1] + 2)) < 6) return l[1] + 2 - b.r;
      }
    }
    if (!onDock(b.x)) return null;
    const f = floorAt(b.x);
    return Math.abs(bottom - f) < 6 ? f - b.r : null;
  }
  function land(b, top) {
    const vy = b.vy;
    if (config.splat && vy > 1150 && b.r >= 7) { splat(b); return; }
    b.y = top - b.r;
    if (vy > 240) { b.vy = -vy * 0.34; b.vx *= 0.8; }
    else { b.vy = 0; b.rest = true; }
  }
  function stepBall(b, dt) {
    if (b.state === 'grab' || b.state === 'roll') return;
    const L = area[0], R = area[0] + area[2], Tp = area[1];
    if (b.rest) {
      if (onDock(b.x)) b.vx += (floorAt(b.x + 3) - floorAt(b.x - 3)) / 6 * GRAV * 0.3 * dt; // roll down the rounded ends
      b.vx *= Math.exp(-2.4 * dt);
      if (Math.abs(b.vx) < 4) b.vx = 0;
      b.x += b.vx * dt; b.rot += b.vx / b.r * dt;
      if (b.x - b.r < L) { b.x = L + b.r; b.vx = Math.abs(b.vx) * 0.4; }
      if (b.x + b.r > R) { b.x = R - b.r; b.vx = -Math.abs(b.vx) * 0.4; }
      const y = support(b);
      if (y === null) { b.rest = false; b.vy = 0; } else b.y = y;
      return;
    }
    const prevBottom = b.y + b.r;
    b.vy += GRAV * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.vx / b.r * dt * 0.6;
    if (b.x - b.r < L) { b.x = L + b.r; b.vx = Math.abs(b.vx) * 0.55; }
    if (b.x + b.r > R) { b.x = R - b.r; b.vx = -Math.abs(b.vx) * 0.55; }
    if (b.y - b.r < Tp) { b.y = Tp + b.r; b.vy = Math.abs(b.vy) * 0.4; }
    if (b.vy > 0) {
      const bottom = b.y + b.r;
      let top = null;
      if (!pageMoving) {
        for (const l of ledges) {
          const t2 = l[1] + 2;
          if (b.x > l[0] - b.r * 0.35 && b.x < l[0] + l[2] + b.r * 0.35 && prevBottom <= t2 + 6 && bottom >= t2 && (top === null || t2 < top)) top = t2;
        }
      }
      if (top === null && onDock(b.x)) { const f = floorAt(b.x); if (prevBottom <= f + 6 && bottom >= f) top = f; }
      if (top !== null) { land(b, top); return; }
    }
    if (b.y > area[1] + area[3] + 120) removeBall(b);
  }
  function drawBall(b) {
    const key = [Math.round(b.x * 2), Math.round(b.y * 2), Math.round(b.rot * 20)].join();
    if (key === b.key) return;
    b.key = key;
    const a = Math.cos(b.rot), s = Math.sin(b.rot);
    b.view.setCenter_([b.x, b.y]);
    b.spin.setTransform_([a, s, -s, a, 0, 0]);
  }
  // One pair per call: merge slow neighbours, splatter a ball that is hit fast.
  function collide() {
    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i], b = balls[j];
        if (a.state !== 'fly' || b.state !== 'fly') continue;
        if (gap([a.x, a.y], [b.x, b.y]) > (a.r + b.r) * 0.75) continue;
        const rel = Math.hypot(a.vx - b.vx, a.vy - b.vy);
        if (rel > 650 && config.splat) { splat(Math.hypot(a.vx, a.vy) >= Math.hypot(b.vx, b.vy) ? a : b); return; }
        if (config.merge && rel < 350) {
          const big = a.r >= b.r ? a : b, small = big === a ? b : a, bottom = big.y + big.r;
          const wa = big.r * big.r, wb = small.r * small.r;
          big.x = (big.x * wa + small.x * wb) / (wa + wb);
          big.vx = (big.vx * wa + small.vx * wb) / (wa + wb); big.vy = (big.vy * wa + small.vy * wb) / (wa + wb);
          big.r = Math.min(maxRadius() * 1.5, Math.sqrt(wa + wb));
          big.y = bottom - big.r;
          layoutBall(big);
          removeBall(small);
          return;
        }
      }
    }
  }

  // ---------- particles and falling flakes ----------
  function stepBits(dt) {
    for (const p of bits.slice()) {
      p.age += dt;
      if (p.age >= p.life) { p.view.removeFromSuperview(); bits.splice(bits.indexOf(p), 1); continue; }
      p.vy += GRAV * 0.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      p.view.setCenter_([p.x, p.y]);
      p.view.setAlpha_(1 - p.age / p.life);
    }
  }
  function clearFlakes() {
    for (const v of flakes) v.removeFromSuperview();
    flakes = [];
  }
  // Flakes are animated once by Core Animation, so falling snow costs the script nothing per frame.
  function buildFlakes() {
    clearFlakes();
    if (!config.falling || !config.flakes || !area || !dock) return;
    let timing = null;
    try { timing = cls('CAMediaTimingFunction').functionWithName_('easeInEaseOut'); } catch (_) {}
    for (let i = 0; i < config.flakes; i++) {
      const s = between(2, 4.6), x = area[0] + random() * area[2], y0 = area[1] - 8;
      const view = dot([0, 0, s, s], rgb(1, 1, 1, between(0.6, 0.95)));
      view.setCenter_([x, y0]);
      overlay.addSubview_(view);
      flakes.push(view);
      try {
        const dur = clamp(16 - s * 2, 5, 14) * between(0.85, 1.15), layer = view.layer();
        const fall = cls('CABasicAnimation').animationWithKeyPath_('position.y');
        fall.setFromValue_(y0); fall.setToValue_(dock.top); fall.setDuration_(dur);
        fall.setRepeatCount_(1e9); fall.setTimeOffset_(random() * dur);
        layer.addAnimation_forKey_(fall, 'SnowDock.fall');
        const sway = cls('CABasicAnimation').animationWithKeyPath_('transform.translation.x');
        sway.setFromValue_(-between(6, 14)); sway.setToValue_(between(6, 14)); sway.setDuration_(between(1.5, 3));
        sway.setAutoreverses_(true); sway.setRepeatCount_(1e9); sway.setTimeOffset_(random() * 2);
        if (timing) sway.setTimingFunction_(timing);
        layer.addAnimation_forKey_(sway, 'SnowDock.sway');
      } catch (_) {}
    }
  }

  // ---------- icons: their tops are ledges for the snowballs ----------
  function scanLedges() {
    if (!scan) {
      if (pageMoving || !dock || Date.now() - scanAt < 1500) return;
      scanAt = Date.now();
      scan = { icons: list('SBIconView', 176).concat(list('SBFolderIconView', 32)), i: 0, window: host.window(), out: [], seen: new Set() };
    }
    const end = Math.min(scan.icons.length, scan.i + 10);
    while (scan.i < end) {
      const icon = scan.icons[scan.i++];
      try {
        if (!icon || !same(icon.window(), scan.window) || !visible(icon)) continue;
        const art = read(icon, '_iconImageView') || read(icon, 'iconImageView') || read(icon, 'folderIconImageView');
        const found = inOverlay(art || icon);
        if (!found) continue;
        const r = found.r;
        if (r[2] < 20 || r[3] < 20 || r[2] > 128 || r[3] > 128 || r[1] + r[3] * 0.55 >= dock.top) continue;
        const key = r.map(v => Math.round(v / 4)).join();
        if (scan.seen.has(key)) continue;
        scan.seen.add(key); scan.out.push(r);
      } catch (_) {}
    }
    if (scan.i < scan.icons.length) return;
    ledges = scan.out; scan = null;
  }

  // ---------- page swipes ----------
  function checkPages() {
    const t = Date.now();
    if (!pager || t - pageAt < 120) return;
    pageAt = t;
    let moving = false;
    try {
      moving = !!(has(pager, 'isScrolling') && pager.isScrolling());
      const s = !moving && has(pager, 'scrollView') && pager.scrollView();
      if (s) moving = !!((has(s, 'isDragging') && s.isDragging()) || (has(s, 'isDecelerating') && s.isDecelerating()) ||
        (has(s, 'isScrollAnimating') && s.isScrollAnimating()));
    } catch (_) {}
    if (moving === pageMoving) return;
    pageMoving = moving;
    if (!moving) { scanAt = -Infinity; return; }
    scan = null; ledges = []; // balls sitting on icons simply fall back to the Dock
  }

  // ---------- main loop ----------
  function tick() {
    refreshSettings();
    checkPages();
    if (!findDock()) {
      if (!dockHidden) { dockHidden = true; overlay.setHidden_(true); endTouch(true); }
      lastT = 0;
      return;
    }
    if (dockHidden) { dockHidden = false; overlay.setHidden_(false); flakesDirty = true; }
    ensureSnow();
    if (flakesDirty) { flakesDirty = false; guarded(buildFlakes); }
    const T = Date.now() / 1000, dt = lastT ? clamp(T - lastT, 0.001, 0.05) : 1 / FPS;
    lastT = T; frame++;
    renderSnow(dt);
    for (const b of balls.slice()) { stepBall(b, dt); if (balls.includes(b)) drawBall(b); }
    if (touch && touch.ball && !balls.includes(touch.ball)) touch = null;
    stepBits(dt);
    if (T - snowAt > 0.4 && snow) { // a little fresh snow settles, with or without the falling visual
      snowAt = T;
      const c = snow.cols[Math.floor(random() * snow.cols.length)];
      c.h = Math.min(16, c.h + 0.45);
    }
    if (frame % 4 === 0) collide();
    scanLedges();
  }

  // ---------- touches ----------
  function velocity(samples) {
    if (samples.length < 2) return [0, 0];
    const last = samples[samples.length - 1];
    let first = samples[0];
    for (const s of samples) if (last[2] - s[2] <= 100) { first = s; break; }
    const dt = (last[2] - first[2]) / 1000;
    return dt < 0.012 ? [0, 0] : [(last[0] - first[0]) / dt, (last[1] - first[1]) / dt];
  }
  function grab(b, p, T) {
    b.state = 'grab'; b.rest = false; b.vx = 0; b.vy = 0;
    touch = { kind: 'grab', ball: b, off: [b.x - p[0], b.y - p[1]], samples: [[p[0], p[1], T]], start: p.slice(), at: T, moved: false };
  }
  function endTouch(cancel) {
    if (!touch) return;
    const t = touch; touch = null;
    const b = t.ball;
    if (!b || !balls.includes(b)) return;
    if (t.kind === 'grab') {
      b.state = 'fly'; b.rest = false;
      if (cancel) { b.vx = 0; b.vy = 0; return; }
      if (!t.moved && Date.now() - t.at < 350) { b.vy = -560; b.vx = (random() - 0.5) * 160; return; }
      const v = velocity(t.samples), k = config.power / 100, m = Math.hypot(v[0], v[1]), cap = 2400;
      const f = m > cap ? cap / m : 1;
      b.vx = v[0] * k * f; b.vy = v[1] * k * f;
    } else {
      b.state = 'fly'; b.rest = true; b.vy = 0;
      b.vx = cancel ? 0 : velocity(t.samples)[0] * 0.4;
    }
  }
  // Returns true when the touch belongs to the snow or a snowball; everything else passes through.
  function onTouch(window, event) {
    if (!enabled || !running || dockHidden || !dock || !event || event.type() !== 0 || !same(window, host.window())) return false;
    const all = event.allTouches();
    if (!all || all.count() !== 1) { endTouch(true); return false; }
    const finger = all.anyObject(), phase = finger.phase();
    const p = finger.locationInView_(overlay);
    if (!Array.isArray(p) || !p.every(Number.isFinite)) return false;
    const T = Date.now();
    if (phase === 0) {
      endTouch(true);
      let hit = null, best = Infinity;
      for (const b of balls) { const d = gap(p, [b.x, b.y]); if (d <= b.r + 9 && d < best) { hit = b; best = d; } }
      if (hit) { grab(hit, p, T); return true; }
      if (!pageMoving && inBand(p)) { touch = { kind: 'carve', ball: null, mass: 0, last: p.slice(), samples: [[p[0], p[1], T]] }; return true; }
      return false;
    }
    if (!touch) return false;
    const t = touch;
    if (phase === 3 || phase === 4) { endTouch(phase === 4); return true; }
    t.samples.push([p[0], p[1], T]);
    if (t.samples.length > 8) t.samples.shift();
    if (t.kind === 'grab') {
      const b = t.ball;
      if (gap(p, t.start) > 6) t.moved = true;
      b.x = clamp(p[0] + t.off[0], area[0] + b.r, area[0] + area[2] - b.r);
      b.y = clamp(p[1] + t.off[1], area[1] + b.r, area[1] + area[3] - b.r);
      return true;
    }
    // carving
    if (p[1] < dock.top - config.band - 30 && !t.ball) return true;
    const x0 = t.last[0], x1 = p[0], n = Math.max(1, Math.ceil(Math.abs(x1 - x0) / 5));
    let got = 0;
    for (let i = 1; i <= n; i++) got += carve(mix(x0, x1, i / n));
    t.mass += got; t.last = p.slice();
    if (t.mass >= 40) {
      const r = clamp(minRadius() * 0.9 + 0.5 * Math.sqrt(t.mass) * config.scale / 100, minRadius(), maxRadius());
      let b = t.ball;
      if (!b) { b = t.ball = addBall(clamp(x1, dock.left, dock.right), floorAt(x1) - r, r); b.state = 'roll'; }
      else if (Math.abs(r - b.r) > 0.4) { b.r = r; layoutBall(b); }
      b.rot += (x1 - x0) / b.r;
      b.x = clamp(x1, dock.left, dock.right);
      b.y = floorAt(b.x) - b.r;
      if (p[1] < b.y - b.r - 24) grab(b, p, T); // lifted off the snow: carry it
    }
    return true;
  }

  // ---------- Home Screen lifecycle ----------
  function locatePager(root, controller) {
    const Icons = klass('SBIconController');
    const icons = (has(Icons, 'sharedInstanceIfExists') && Icons.sharedInstanceIfExists()) || read(Icons, 'sharedInstance');
    for (const owner of [controller, read(controller, 'iconManager'), icons, read(icons, 'iconManager')]) {
      const view = read(read(owner, 'rootFolderController'), 'rootFolderView');
      for (let v = view, depth = 0; v && depth < 32; depth++, v = read(v, 'superview')) if (same(v, root)) return view;
    }
    return list('SBRootFolderView', 6).find(v => same(v.window(), root.window())) || null;
  }
  function home() {
    const app = cls('UIApplication').sharedApplication();
    if (has(app, 'accessibilityFrontMostApplication')) {
      const front = app.accessibilityFrontMostApplication();
      if (front && (!has(front, 'bundleIdentifier') || String(front.bundleIdentifier()) !== 'com.apple.springboard')) return null;
    }
    const lock = read(klass('SBLockScreenManager'), 'sharedInstance');
    if (read(lock, 'isUILocked')) return null;
    const scene = read(read(app, 'windowSceneManager'), 'embeddedDisplayWindowScene');
    const controller = read(read(scene, 'homeScreenController'), 'homeScreenViewController');
    const root = read(controller, 'viewIfLoaded');
    if (!root || root.isHidden() || !root.window()) return null;
    return { root, controller };
  }
  function layout(root) {
    const bounds = root.bounds();
    if (!rect(bounds)) return false;
    const old = area;
    area = bounds;
    if (old && bounds.some((v, i) => v !== old[i])) {
      // Rotation: carry the balls to the matching spot and rebuild the snow.
      for (const b of balls) { b.x *= bounds[2] / old[2]; b.y *= bounds[3] / old[3]; b.rest = false; b.vx = b.vy = 0; b.state = b.state === 'grab' || b.state === 'roll' ? 'fly' : b.state; }
      touch = null; clearSnow(); ledges = []; scan = null; dockAt = -Infinity;
    }
    return true;
  }
  function pause() {
    if (!running) return;
    running = false;
    if (stopTick) { stopTick(); stopTick = null; }
    endTouch(true);
    lastT = 0; flakesDirty = true; // iOS drops animations while hidden
    if (overlay) overlay.setHidden_(true);
  }
  function probe() {
    if (!enabled || failures >= 5) return false;
    applySettings();
    const found = home();
    if (!found) { pause(); return false; }
    const { root, controller } = found;
    if (!overlay) {
      overlay = cls('UIView').alloc().initWithFrame_(root.bounds());
      overlay.setUserInteractionEnabled_(false);
      overlay.setAccessibilityElementsHidden_(true);
      overlay.setAutoresizingMask_(18);
      overlay.setClipsToBounds_(true);
      overlay.setHidden_(true);
      whenGone(overlay, 'setHidden:', 1);
    }
    if (!same(root, host) || !same(overlay.superview(), root)) {
      overlay.removeFromSuperview();
      root.addSubview_(overlay);
      host = root; pager = null; pageMoving = false;
      clearSnow(); ledges = []; scan = null; dockAt = -Infinity;
    }
    if (!layout(root)) { pause(); return false; }
    if (!pager) { try { pager = locatePager(root, controller); } catch (_) {} }
    if (!running) {
      running = true; dockHidden = false; lastT = 0;
      dockAt = -Infinity; dockSeen = Date.now(); pageAt = -Infinity; scanAt = -Infinity;
      overlay.setHidden_(false);
      stopTick = every(1 / FPS, () => guarded(tick));
    }
    if (!ready) { ready = true; log('SnowDock 1.0: Home Screen overlay ready'); }
    return true;
  }
  function guarded(fn) {
    try { fn(); }
    catch (error) {
      // Log and carry on: one bad call must never reset the snow.
      if (lastError !== String(error)) { lastError = String(error); failures++; log('SnowDock:', lastError); }
      if (failures >= 5) { try { pause(); } catch (_) {} }
    }
  }
  function enterHome() {
    for (const delay of [0, 0.05, 0.15, 0.35]) after(delay, () => guarded(() => { if (enabled && !running) probe(); }));
  }

  // ---------- hooks ----------
  hook('SpringBoard', 'frontDisplayDidChange:', (self, orig, display) => {
    orig();
    guarded(() => {
      const id = has(display, 'bundleIdentifier') ? String(display.bundleIdentifier() || '') : '';
      if (id && id !== 'com.apple.springboard') pause();
      else if (enabled) enterHome();
    });
  });
  try {
    hook('UIWindow', 'sendEvent:', (window, orig, event) => {
      try { if (onTouch(window, event)) return; }
      catch (_) { try { endTouch(true); } catch (_) {} touch = null; }
      return orig();
    });
  } catch (error) { log('SnowDock: touch unavailable:', String(error)); }

  function start() {
    failures = 0;
    if (!stopProbe) stopProbe = every(0.5, () => guarded(probe));
    enterHome();
  }
  onPrefs(() => guarded(() => {
    failures = 0;
    applySettings();
    if (enabled) probe();
  }));
  onSwitch(value => guarded(() => {
    enabled = !!value;
    if (enabled) { start(); return; }
    if (stopProbe) { stopProbe(); stopProbe = null; }
    pause();
    for (const b of balls.slice()) removeBall(b);
    for (const p of bits) p.view.removeFromSuperview();
    bits = [];
    clearSnow(); clearFlakes();
    if (overlay) overlay.removeFromSuperview();
    host = null;
  }));
  applySettings();
  guarded(start);
})();
