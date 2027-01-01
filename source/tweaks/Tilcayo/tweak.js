// Tilcayo 2.2 — a touch-transparent Home Screen overlay. It never changes scenes or icon frames.
//
// How it works:
//  * Every cat is the same kind of object: a state, a timer and (optionally) one movement.
//  * A movement is handed to Core Animation once; the JS timer only swaps frames and poses.
//  * All behaviour runs on a virtual clock that stops while the Home Screen is not visible,
//    so opening an app or changing pages never restarts anything.
(() => {
  const ART = /* TILCAYO_ASSETS */ {};
  const SIDE = 64, FPS = 30, KEY = 'Tilcayo.move', SHADE_TAG = 0x544c4359;
  const WALK = ['walk-0', 'walk-1', 'walk-0', 'walk-2'];
  const MODES = ['Patrol', 'DVD', 'Wander', 'Aisles'];
  const LANES = [0.33, 0.55, 0.73, 0.55];
  const REPO = 'https://github.com/VityaIG1/VityaRepo';

  // ---------- small helpers ----------
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const wave = t => Math.sin(Math.PI * clamp(t, 0, 1));
  const has = (o, sel) => !!o && !!o.call('respondsToSelector:', sel);
  const same = (a, b) => !!a && !!b && (a === b || !!a.isEqual_(b));
  const rect = a => Array.isArray(a) && a.length === 4 && a.every(Number.isFinite) && a[2] > 0 && a[3] > 0;
  const read = (o, sel) => { try { return has(o, sel) ? o.call(sel) : null; } catch (_) { return null; } };
  const klass = name => { try { return cls(name); } catch (_) { return null; } };
  const isKind = (o, type) => { try { return !!type && has(o, 'isKindOfClass:') && !!o.isKindOfClass_(type); } catch (_) { return false; } };
  const random = Math.random;
  const between = (a, b) => a + random() * (b - a);

  // ---------- global state ----------
  let enabled = true, config = null, overlay = null, host = null, pager = null, area = null, points = null, size = 0;
  let cats = [], running = false, stopTick = null, stopProbe = null, lastError = '', failures = 0, ready = false;
  let dock = null, dockAt = -Infinity, dockSeen = -Infinity, pageMoving = false, pageAt = -Infinity;
  let scan = null, scanAt = -Infinity, shades = [], landings = [], ledges = [], walls = [], shadeAt = -Infinity, shadeBroken = false;
  let touch = null, menu = null;
  let dockApps = [], dockCount = 0, eat = null, nextEat = 0;
  const images = Object.create(null);

  // Virtual clock: frozen while we are off screen.
  let frozenAt = Date.now(), lost = frozenAt;
  const now = () => (frozenAt === null ? Date.now() : frozenAt) - lost;
  const freeze = () => { if (frozenAt === null) frozenAt = Date.now(); };
  const thaw = () => { if (frozenAt !== null) { lost += Date.now() - frozenAt; frozenAt = null; } };

  // ---------- settings ----------
  function text(key) { const v = pref(key); return v == null ? '' : String(v).trim(); }
  function number(key, fallback, min, max) {
    const raw = text(key), n = raw === '' ? fallback : Number(raw);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  }
  function flag(key) { const v = text(key); return v ? !/^(false|0|no|off)$/i.test(v) : true; }
  function readSettings() {
    const raw = text('mode').toLowerCase();
    return {
      mode: MODES.find(m => m.toLowerCase() === raw) || MODES[Number(raw)] || 'Patrol',
      speed: number('speed', 80, 20, 800), gait: number('gait', 8, 2, 24), scale: number('scale', 100, 30, 350),
      radius: number('radius', 100, 45, 240), count: Math.round(number('count', 1, 1, 10)),
      shade: flag('shade'), moods: flag('moods'), dock: flag('dockMode'), tap: flag('tap'), drag: flag('drag'), corner: flag('corner')
    };
  }
  const SETTING_KEYS = ['mode', 'speed', 'gait', 'scale', 'radius', 'count', 'shade', 'moods', 'dock', 'tap', 'drag', 'corner'];
  // Applies changed settings without restarting the cats. Returns true when something changed.
  function applySettings(next) {
    next = next || readSettings();
    const old = config;
    if (old && SETTING_KEYS.every(k => old[k] === next[k])) return false;
    config = next;
    scanAt = -Infinity;
    if (!old) return true;
    if (old.shade !== next.shade) { clearShades(); shadeBroken = false; }
    if (old.drag && !next.drag) for (const c of cats) if (c.state === 'grab') drop(c, false);
    if (old.mode !== next.mode || old.speed !== next.speed || old.dock !== next.dock) {
      endEat(false); dockApps = []; nextEat = 0;
      for (const c of cats) if (c.state !== 'grab') {
        halt(c);
        if (old.dock !== next.dock) c.seat = null;
        if (old.dock !== next.dock) next.dock ? toDock(c) : set(c, 'idle', 60);
        else if (!next.dock && c.state !== 'seated') set(c, 'idle', 60);
      }
      dockAt = -Infinity;
    }
    // Leaving Dock mode while the Dock kept the overlay frozen: show it again at once.
    if (old.dock && !next.dock && running && overlay && frozenAt !== null) resume();
    return true;
  }
  let prefAt = -Infinity;
  // Settings can change while the tweak lives in SpringBoard: read them again now and then.
  function refreshSettings() {
    const t = Date.now();
    if (t - prefAt < 250) return false;
    prefAt = t;
    return applySettings();
  }

  // ---------- views ----------
  function image(name) {
    if (!images[name]) {
      if (!ART[name]) {
        if (name !== 'walk-0' && ART['walk-0']) return image('walk-0');
        throw new Error('missing packaged image ' + name);
      }
      const data = cls('NSData').alloc().initWithBase64EncodedString_options_(ART[name], 0);
      const value = data && cls('UIImage').imageWithData_(data);
      if (!value) throw new Error('could not load ' + name);
      images[name] = value;
    }
    return images[name];
  }
  function picture(name) {
    const v = cls('UIImageView').alloc().initWithImage_(image(name));
    v.setUserInteractionEnabled_(false);
    v.setAccessibilityElementsHidden_(true);
    v.setContentMode_(1);
    return v;
  }
  function makeCat(id) {
    const view = picture('walk-0');
    view.setBounds_([0, 0, size, size]);
    overlay.addSubview_(view);
    const [l, r, t, b] = points;
    const c = { id, view, layer: view.layer(), x: mix(l, r, (0.13 + id * 0.37) % 1), y: mix(t, b, (0.33 + id * 0.19) % 0.9),
      state: 'idle', t0: now(), until: now() + 100 + id * 140, move: null, next: '', hops: [], seen: [],
      face: 1, dx: id % 2 ? -1 : 1, dy: 0.72, lane: id % 4, turnAt: 0, dashUntil: 0, moodAt: now() + between(4000, 8000),
      hopAt: -Infinity, dropAt: -Infinity, tilt: 0, seat: null, frame: 'walk-0', shape: '', bed: null, zzz: null, asleep: false, sleptAt: -Infinity, placed: false, wall: '', wallStage: 0, afterWall: false, eatSide: 1, fromWall: '' };
    view.setCenter_([c.x, c.y]);
    return c;
  }
  function removeCat(c) {
    if (eat && eat.cat === c) endEat(false);
    if (touch && touch.cat === c) touch = null;
    c.view.removeFromSuperview();
    if (c.bed) { c.bed.removeFromSuperview(); c.zzz.removeFromSuperview(); }
  }
  function syncCats() {
    while (cats.length > config.count) removeCat(cats.pop());
    while (cats.length < config.count) cats.push(makeCat(cats.length));
  }

  // ---------- movement ----------
  function along(m, t) {
    let u = clamp((t - m.t0) / m.ms, 0, 1);
    const phase = u;
    if (m.arc) u = ease((u - 0.15) / 0.7);
    const p = m.points;
    let x, y;
    if (p.length === 2) { x = mix(p[0][0], p[1][0], u); y = mix(p[0][1], p[1][1], u); }
    else {
      let d = u * m.lengths[p.length - 1], i = 1;
      while (i < p.length - 1 && m.lengths[i] < d) i++;
      const q = clamp((d - m.lengths[i - 1]) / Math.max(0.001, m.lengths[i] - m.lengths[i - 1]), 0, 1);
      x = mix(p[i - 1][0], p[i][0], q); y = mix(p[i - 1][1], p[i][1], q);
    }
    if (m.arc) y = Math.max(points[2], y - wave((phase - 0.15) / 0.7) * m.arc);
    return [x, y];
  }
  const where = (c, t = now()) => c.move ? along(c.move, t) : [c.x, c.y];
  // Hands the rest of the current movement to Core Animation.
  function animate(c) {
    c.layer.removeAnimationForKey_(KEY);
    const m = c.move;
    if (!m) { c.view.setCenter_([c.x, c.y]); return; }
    const from = now(), left = Math.max(1, m.t0 + m.ms - from);
    const steps = m.arc ? 24 : m.points.length === 2 ? 1 : clamp(Math.ceil(m.lengths[m.lengths.length - 1] / 8), 2, 120);
    const NSValue = cls('NSValue'), values = [];
    for (let i = 0; i <= steps; i++) values.push(NSValue.valueWithCGPoint_(along(m, from + left * i / steps)));
    const curve = cls('CAKeyframeAnimation').animationWithKeyPath_('position');
    curve.setValues_(values);
    curve.setCalculationMode_('linear');
    curve.setDuration_(left / 1000);
    c.view.setCenter_(along(m, m.t0 + m.ms));
    c.layer.addAnimation_forKey_(curve, KEY);
  }
  // Stops where the cat is right now.
  function halt(c) {
    if (!c.move) return;
    [c.x, c.y] = where(c);
    c.move = null;
    animate(c);
  }
  function set(c, state, ms) {
    c.state = state; c.t0 = now(); c.until = c.t0 + ms;
  }
  function travel(c, state, path, ms, arc = 0) {
    const lengths = [0];
    for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + gap(path[i - 1], path[i]));
    set(c, state, ms);
    c.move = { points: path, lengths, t0: c.t0, ms, arc };
    const dx = path[path.length - 1][0] - path[0][0];
    if (Math.abs(dx) > 2) c.face = Math.sign(dx);
    animate(c);
  }
  function hop(c, to, next) {
    const from = where(c), d = gap(from, to), flip = next === 'flipDock';
    c.move = null; [c.x, c.y] = from;
    c.next = next;
    c.fromWall = c.state === 'wall' ? c.wall : '';
    const ms = flip ? clamp(620 + d / (300 + config.speed * 0.5) * 1000, 640, 1100) : clamp(300 + d / (260 + config.speed * 0.6) * 1000, 400, 1300);
    const arc = flip ? clamp(size * 1.05 + d * 0.16, 72, 180) : clamp(size * 0.45 + d * 0.1, 24, 104);
    travel(c, 'hop', [from, to], ms, arc);
  }

  // ---------- roaming ----------
  function wallTime(c, dx, dy) {
    const [l, r, t, b] = points;
    const tx = dx > 0 ? (r - c.x) / dx : dx < 0 ? (l - c.x) / dx : Infinity;
    const ty = dy > 0 ? (b - c.y) / dy : dy < 0 ? (t - c.y) / dy : Infinity;
    return Math.max(0, Math.min(tx, ty));
  }
  function reflect(c) {
    const [l, r, t, b] = points;
    const hitX = (c.x <= l + 1.5 && c.dx < 0) || (c.x >= r - 1.5 && c.dx > 0);
    const hitY = (c.y <= t + 1.5 && c.dy < 0) || (c.y >= b - 1.5 && c.dy > 0);
    if (hitX) c.dx = -c.dx;
    if (hitY) c.dy = -c.dy;
    return hitX && hitY;
  }
  function roam(c) {
    const [l, r, t, b] = points, T = now();
    const dashing = T < c.dashUntil, state = dashing ? 'dash' : 'walk';
    const speed = config.speed * (dashing ? 1.75 : 1);
    c.x = clamp(c.x, l, r); c.y = clamp(c.y, t, b);
    let path;
    if (config.mode === 'Patrol') {
      if ((c.dx > 0 && c.x >= r - 1) || (c.dx < 0 && c.x <= l + 1)) { c.dx = -c.dx; c.lane = (c.lane + 1) % LANES.length; }
      c.dx = c.dx < 0 ? -1 : 1;
      const x = c.dx > 0 ? r : l, reach = Math.abs(x - c.x) * 0.55;
      path = [[c.x, c.y], [x, c.y + clamp(mix(t, b, LANES[c.lane]) - c.y, -reach, reach)]];
    } else if (config.mode === 'Aisles') {
      const route = walls.length || scanAt > -Infinity ? findRoute([c.x, c.y]) : [];
      if (!route.length) { set(c, 'idle', 500); return; }
      path = [[c.x, c.y], ...route];
    } else {
      if (config.mode === 'Wander' && T >= c.turnAt) {
        const a = random() * 2 * Math.PI;
        c.dx = Math.cos(a); c.dy = Math.sin(a); c.turnAt = T + between(900, 2600);
      }
      if (reflect(c) && config.mode === 'DVD' && config.corner) c.hopAt = T;
      const n = Math.hypot(c.dx, c.dy) || 1, ux = c.dx / n, uy = c.dy / n;
      let d = wallTime(c, ux, uy);
      if (config.mode === 'Wander') d = Math.min(d, speed * Math.max(0.12, (c.turnAt - T) / 1000));
      path = [[c.x, c.y], [c.x + ux * d, c.y + uy * d]];
    }
    let length = 0;
    for (let i = 1; i < path.length; i++) length += gap(path[i - 1], path[i]);
    if (length < 1) { c.dx = -c.dx; c.dy = -c.dy; set(c, 'idle', 120); return; }
    travel(c, state, path, Math.max(60, length / speed * 1000));
  }
  // Breadth-first search over a coarse grid, heading for a far free cell.
  function findRoute(origin) {
    const [l, r, t, b] = points, cell = 18, pad = clamp(size * 0.22, 5, 20);
    const cols = Math.floor((r - l) / cell) + 1, rows = Math.floor((b - t) / cell) + 1;
    const xy = i => [l + (i % cols) * cell, t + Math.floor(i / cols) * cell];
    const blocked = i => {
      const [x, y] = xy(i);
      return walls.some(w => x > w[0] - pad && x < w[0] + w[2] + pad && y > w[1] - pad && y < w[1] + w[3] + pad);
    };
    const start = clamp(Math.round((origin[0] - l) / cell), 0, cols - 1) + clamp(Math.round((origin[1] - t) / cell), 0, rows - 1) * cols;
    const parent = new Int32Array(cols * rows).fill(-1), closed = new Uint8Array(cols * rows), queue = [start];
    parent[start] = start; closed[start] = blocked(start) ? 1 : 0;
    let best = start, score = -Infinity;
    for (let j = 0; j < queue.length; j++) {
      const i = queue[j], k = i % cols;
      for (const n of [k > 0 ? i - 1 : -1, k < cols - 1 ? i + 1 : -1, i - cols, i + cols]) {
        if (n < 0 || n >= cols * rows || parent[n] !== -1) continue;
        const wall = blocked(n);
        if (wall && !closed[i]) continue; // may only leave a wall, never enter one
        parent[n] = i; closed[n] = wall ? 1 : 0; queue.push(n);
        const value = Math.min(gap(xy(n), origin), 260) + random() * 90;
        if (!wall && value > score) { score = value; best = n; }
      }
    }
    const cellsOnWay = [];
    for (let i = best; i !== start; i = parent[i]) cellsOnWay.push(i);
    cellsOnWay.reverse();
    // Keep only the turns.
    return cellsOnWay.filter((id, n) => n === cellsOnWay.length - 1 || cellsOnWay[n + 1] - id !== id - (n ? cellsOnWay[n - 1] : start)).map(xy);
  }

  // ---------- Dock life ----------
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
          const mid = clamp(b[0] + b[2] / 2, points[0], points[1]), inset = Math.min(b[2] * 0.45, size * 0.46 + 5);
          found = { view: v, top: b[1],
            left: Math.min(mid, Math.max(b[0] + inset, points[0])), right: Math.max(mid, Math.min(b[0] + b[2] - inset, points[1])),
            y: clamp(b[1] + Math.min(26, b[3] * 0.3) - size * 0.43, points[2], points[3]) };
          break;
        } catch (_) {}
      }
      if (found) break;
    }
    if (found) { dock = found; dockSeen = t; }
    else if (t - dockSeen > 1200) dock = null; // tolerate a short glitch during page swipes
    return dock;
  }
  const dockPoint = (c, x = c.x) => [clamp(x, dock.left, dock.right), dock.y];
  function toDock(c) {
    c.hops = []; c.seat = null; c.wallStage = 0; c.afterWall = false; c.wall = ''; c.fromWall = '';
    if (!dock) { set(c, 'idle', 100); return; }
    const target = dockPoint(c);
    if (gap(where(c), target) < 6) { halt(c); [c.x, c.y] = target; c.view.setCenter_(target); set(c, 'idle', between(150, 500)); }
    else hop(c, target, 'rest');
  }
  function stroll(c, next) {
    const w = dock.right - dock.left, left = dock.left + w * 0.1, right = dock.right - w * 0.1;
    const x = c.x < (left + right) / 2 ? between(mix(left, right, 0.6), right) : between(left, mix(left, right, 0.4));
    const d = Math.abs(x - c.x);
    if (d < 10) { set(c, next, 300); return; }
    c.next = next;
    travel(c, 'walk', [[c.x, dock.y], [x, dock.y]], clamp(140 + d / (95 + config.speed * 0.25) * 1000, 350, 1600));
  }
  const ledgePoints = () => pageMoving ? [] : ledges
    .filter(r => r[1] + r[3] * 0.55 < dock.top)
    .map(r => [clamp(r[0] + r[2] / 2, points[0], points[1]), Math.max(points[2], r[1] - size * 0.465)])
    .filter(p => p[1] < dock.y - 12);
  function planParkour(c) {
    const pool = ledgePoints(), reach = clamp((points[1] - points[0]) * 0.92, 210, 440);
    const wanted = Math.min(pool.length, 3 + Math.floor(random() * 3)), path = [];
    let from = [c.x, c.y];
    while (path.length < wanted) {
      let best = null, value = -Infinity;
      for (const p of pool) {
        const d = gap(p, from);
        if (d < 22 || (path.length && d > reach) || path.some(q => gap(p, q) < 16)) continue;
        const score = random() * 2.5 - d * 0.006 - (c.seen.some(q => gap(p, q) < 16) ? 4 : 0);
        if (score > value) { best = p; value = score; }
      }
      if (!best) break;
      path.push(best); from = best;
    }
    c.seen = c.seen.concat(path).slice(-18);
    return path;
  }
  function nextHop(c) {
    const p = c.hops.shift();
    if (p) hop(c, p, 'perch');
    else hop(c, dockPoint(c, between(dock.left, dock.right)), 'rest');
  }

  // ---------- wall tricks ----------
  const wallTilt = side => side === 'left' ? Math.PI / 2 : -Math.PI / 2;
  function wallPoint(side) {
    const low = points[2] + size * 1.3;
    const high = Math.max(low + 1, (dock ? dock.top : points[3]) - size * 1.4);
    return [side === 'left' ? points[0] : points[1], between(low, high)];
  }
  function startWall(c) {
    if (!dock || pageMoving) { set(c, 'idle', 200); return; }
    c.hops = []; c.seat = null; c.wallStage = 0; c.afterWall = true;
    c.wall = random() < 0.5 ? 'left' : 'right';
    hop(c, wallPoint(c.wall), 'wall');
  }
  const nextAction = c => { const r = random(); return r < 0.48 ? 'play' : r < 0.82 ? 'wall' : 'doze'; };

  // ---------- Dock snack ----------
  const EAT_MS = 3600, EAT_BITES = 8;
  function loneDockApp(exclude) {
    if (!config.dock || pageMoving || !dock || eat) return null;
    if (cats.some(o => o !== exclude && (o.state === 'eat' || o.state === 'eatGo'))) return null;
    if (dockApps.length !== 1 || dockCount !== 1) return null;
    const e = dockApps[0];
    if (!e || !e.art || !rect(e.r) || !visible(e.art)) return null;
    if (has(e.art, 'isHidden') && e.art.isHidden()) return null;
    if (!same(read(e.art, 'window'), host.window())) return null;
    const found = inOverlay(e.art);
    if (!found) return null;
    e.r = found.r;
    return e;
  }
  function eatStand(r, from) {
    const cx = r[0] + r[2] / 2, off = r[2] / 2 + size * 0.44;
    let x = clamp(cx - off, dock.left, dock.right), side = 1;
    if (cx - off < dock.left || (cx + off <= dock.right && Math.abs(cx + off - from) < Math.abs(x - from))) {
      x = clamp(cx + off, dock.left, dock.right); side = -1;
    }
    return { x, side };
  }
  function startEat(c, e) {
    if (!e) return false;
    const spot = eatStand(e.r, c.x);
    c.seat = null; c.hops = []; c.afterWall = false; c.wallStage = 0; c.eatSide = spot.side;
    const d = Math.abs(spot.x - c.x);
    travel(c, 'eatGo', [[c.x, dock.y], [spot.x, dock.y]], d < 3 ? 60 : clamp(240 + d / (120 + config.speed * 0.3) * 1000, 300, 1500));
    return true;
  }
  function tryEat(c) {
    const T = now();
    if (!nextEat) nextEat = T + between(6000, 12000);
    if (T < nextEat) return false;
    const e = loneDockApp(c);
    if (!e) return false;
    if (random() < 0.2) { nextEat = T + between(3000, 6000); return false; }
    return startEat(c, e);
  }
  function beginEat(c) {
    const e = loneDockApp(c), T = now();
    if (!e) { set(c, 'rest', 240); return; }
    let copy = null;
    try {
      const r = e.r;
      copy = cls('UIView').alloc().initWithFrame_(r);
      copy.setClipsToBounds_(true);
      copy.setUserInteractionEnabled_(false);
      copy.setAccessibilityElementsHidden_(true);
      let inner = null;
      if (has(e.art, 'snapshotViewAfterScreenUpdates:')) {
        try { inner = e.art.snapshotViewAfterScreenUpdates_(false); } catch (_) { inner = null; }
      }
      if (!inner) {
        const img = read(e.art, 'image') || read(e.art, '_image');
        if (!img) throw new Error('icon image unavailable');
        inner = cls('UIImageView').alloc().initWithImage_(img);
      }
      inner.setFrame_([0, 0, r[2], r[3]]);
      if (has(inner, 'setUserInteractionEnabled_')) inner.setUserInteractionEnabled_(false);
      if (has(inner, 'setAccessibilityElementsHidden_')) inner.setAccessibilityElementsHidden_(true);
      copy.addSubview_(inner);
      overlay.addSubview_(copy);
      e.art.setHidden_(true);
      eat = { cat: c, art: e.art, copy, inner, rect: r, step: -1 };
      log('Tilcayo: Dock snack started');
      const spot = eatStand(r, c.x);
      c.x = spot.x; c.y = dock.y; c.face = c.eatSide = spot.side;
      c.view.setCenter_([c.x, c.y]);
      copy.setAlpha_(1);
      set(c, 'eat', EAT_MS);
    } catch (error) {
      if (copy) { try { copy.removeFromSuperview(); } catch (_) {} }
      log('Tilcayo: Dock snack unavailable:', String(error));
      nextEat = T + between(14000, 22000);
      set(c, 'rest', 260);
    }
  }
  function updateEat(T) {
    if (!eat || !eat.copy) return;
    const c = eat.cat, p = clamp((T - c.t0) / Math.max(1, c.until - c.t0), 0, 1);
    const step = Math.floor(p * EAT_BITES);
    if (step === eat.step) return;
    eat.step = step;
    try { eat.copy.setAlpha_(clamp(1 - ease(p), 0, 1)); } catch (_) {}
  }
  function fadeBack(view) {
    try {
      view.setAlpha_(1);
      const layer = view.layer();
      if (!layer || !has(layer, 'addAnimation:forKey:')) return;
      const a = cls('CABasicAnimation').animationWithKeyPath_('opacity');
      a.setFromValue_(0); a.setToValue_(1); a.setDuration_(0.45);
      layer.addAnimation_forKey_(a, 'Tilcayo.fade');
    } catch (_) {}
  }
  function endEat(restore) {
    if (!eat) return;
    const e = eat; eat = null;
    try { if (e.copy) e.copy.removeFromSuperview(); } catch (_) {}
    try {
      if (e.art) {
        if (has(e.art, 'setHidden:')) e.art.setHidden_(false);
        if (restore) fadeBack(e.art);
      }
    } catch (_) {}
    if (restore) nextEat = now() + between(18000, 32000);
  }

  // Called when a cat's current state runs out.
  function finish(c) {
    if (c.move) { [c.x, c.y] = along(c.move, c.move.t0 + c.move.ms); c.move = null; c.view.setCenter_([c.x, c.y]); }
    const state = c.state;
    if (state === 'grab' || state === 'seated') return;
    if (state === 'eatGo') { beginEat(c); return; }
    if (state === 'eat') { endEat(true); set(c, 'rest', between(600, 1400)); return; }
    if (state === 'doze') { set(c, 'sleep', between(2600, 5200)); return; }
    if (state === 'sleep') { set(c, 'wake', 780); return; }
    if (!config.dock) { roam(c); return; }
    if (!dock) { set(c, 'idle', 200); return; }
    if (state !== 'hop' && state !== 'perch' && state !== 'wall' && state !== 'flipDock' && Math.abs(c.y - dock.y) > 5) { toDock(c); return; }
    if (state === 'hop') {
      if (c.next === 'perch') set(c, 'perch', between(110, 240));
      else if (c.next === 'wall') set(c, 'wall', between(300, 560));
      else if (c.next === 'flipDock') { c.dropAt = now(); c.wallStage = 0; c.afterWall = false; set(c, 'rest', between(320, 560)); }
      else set(c, 'rest', 220);
    }
    else if (state === 'perch') {
      if (c.afterWall) { c.afterWall = false; hop(c, dockPoint(c, between(dock.left, dock.right)), 'flipDock'); }
      else nextHop(c);
    }
    else if (state === 'wall') {
      if (c.wallStage === 0) {
        c.wallStage = 1;
        const prev = c.wall;
        c.wall = c.wall === 'left' ? 'right' : 'left';
        hop(c, wallPoint(c.wall), 'wall');
        c.fromWall = prev;
      } else {
        const pool = ledgePoints();
        if (pool.length) hop(c, pool[Math.floor(random() * pool.length)], 'perch');
        else { c.afterWall = false; hop(c, dockPoint(c, between(dock.left, dock.right)), 'flipDock'); }
      }
    }
    else if (state === 'walk') {
      if (c.next === 'wall') { startWall(c); return; }
      set(c, c.next || 'play', c.next === 'doze' ? 520 : 420);
    }
    else if (state === 'idle') { if (tryEat(c)) return; stroll(c, nextAction(c)); }
    else if (state === 'play') { set(c, 'flip', 640); c.move = { points: [[c.x, c.y], [c.x, c.y]], lengths: [0, 0], t0: c.t0, ms: 640, arc: clamp(size * 0.7, 32, 90) }; animate(c); }
    else if (state === 'flip') {
      c.hops = planParkour(c);
      if (c.hops.length) nextHop(c); else set(c, 'doze', 520);
    }
    else if (state === 'rest') { if (tryEat(c)) return; stroll(c, nextAction(c)); }
    else set(c, 'idle', between(160, 520)); // wake and anything else
  }

  // ---------- drawing ----------
  function draw(c, T) {
    const state = c.state, phase = clamp((T - c.t0) / Math.max(1, c.until - c.t0), 0, 1);
    const walking = state === 'walk' || state === 'dash' || state === 'eatGo';
    const step = walking ? (Math.abs(Math.floor((T - c.t0) * config.gait * (state === 'dash' ? 1.45 : 1) / 1000)) % WALK.length) || 0 : 0;
    const frame = WALK[step];
    if (frame !== c.frame) { c.view.setImage_(image(frame)); c.frame = frame; }
    let sx = 1, sy = 1, lift = 0, tilt = 0, sleep = 0;
    if (walking) {
      const odd = step % 2;
      sx += odd ? -0.035 : 0.035; sy -= odd ? -0.045 : 0.045; lift -= odd * 2.8 * size / SIDE; tilt = odd ? c.face * 0.035 : 0;
    } else if (state === 'grab') { sx = 0.91; sy = 1.16; tilt = c.tilt *= 0.86; }
    else if (state === 'stretch') { const q = wave(ease(phase)); sx += 0.22 * q; sy -= 0.23 * q; lift = size * 0.095 * q; tilt = -0.12 * c.face * q; }
    else if (state === 'play') { const q = wave(phase); sx += 0.12 * q; sy -= 0.14 * q; tilt = c.face * 0.25 * q * Math.sin(phase * Math.PI * 4); }
    else if (state === 'eat') { const q = Math.sin(phase * Math.PI * 16), bite = Math.abs(q); sx += 0.06 * bite; sy -= 0.07 * bite; lift = -size * 0.02; tilt = c.face * 0.07 * q; }
    else if (state === 'flip') {
      const q = clamp((phase - 0.15) / 0.7, 0, 1), squash = 0.25 * wave(phase / 0.2) + 0.3 * wave((phase - 0.82) / 0.18);
      sx += squash * 0.9; sy -= squash; lift = size * squash * 0.4; tilt = c.face * 2 * Math.PI * ease(q);
    } else if (state === 'wall') {
      const q = wave(phase), breathe = Math.sin(phase * Math.PI * 6) * 0.035;
      tilt = wallTilt(c.wall) + (c.wall === 'left' ? -1 : 1) * 0.06 * q;
      sx += 0.06 * q; sy -= 0.08 * q + breathe; lift = 0;
    } else if (state === 'hop') {
      const flight = wave((phase - 0.15) / 0.7), squash = 0.27 * wave(phase / 0.17) + 0.32 * wave((phase - 0.83) / 0.17);
      if (c.next === 'flipDock') {
        // The backflip happens in the air between the icon and the Dock.
        const q = clamp((phase - 0.05) / 0.82, 0, 1), tuck = wave(q);
        sx += squash - 0.16 * tuck; sy -= squash - 0.1 * tuck; lift = size * (squash * 0.4 + 0.09 * tuck);
        tilt = -c.face * 2 * Math.PI * ease(q);
      } else {
        sx += squash + flight * 0.2; sy -= squash + flight * 0.1; lift = size * squash * 0.4; tilt = c.face * 0.45 * flight * (phase * 2 - 1);
        if (c.next === 'wall') {
          const from = c.fromWall ? wallTilt(c.fromWall) : 0;
          tilt = mix(from, wallTilt(c.wall), ease(clamp((phase - 0.1) / 0.62, 0, 1)));
        } else if (c.fromWall) {
          tilt = wallTilt(c.fromWall) * (1 - ease(clamp((phase - 0.2) / 0.55, 0, 1)));
        }
      }
    } else if (state === 'doze' || state === 'sleep' || state === 'wake') {
      sleep = state === 'sleep' ? 1 : state === 'doze' ? ease(phase) : 1 - ease(phase);
      sx += 0.19 * sleep; sy -= 0.38 * sleep; lift = size * 0.16 * sleep;
    }
    const hopping = (T - c.hopAt) / 380, landing = (T - c.dropAt) / 270;
    if (hopping >= 0 && hopping < 1) { const q = wave(hopping); sx -= 0.11 * q; sy += 0.15 * q; lift -= Math.min(21, size * 0.27) * q; }
    if (landing >= 0 && landing < 1) { const q = Math.sin(landing * Math.PI * 2) * (1 - landing) ** 2; sx += 0.31 * q; sy -= 0.32 * q; }
    const shape = [c.face, Math.round(sx * 50), Math.round(sy * 50), Math.round(lift), Math.round(tilt * 50)].join();
    if (shape !== c.shape) {
      const a = Math.cos(tilt), b = Math.sin(tilt);
      c.view.setTransform_([c.face * sx * a, c.face * sx * b, -sy * b, sy * a, 0, lift]);
      c.shape = shape;
    }
    drawSleep(c, T, sleep);
  }
  function drawSleep(c, T, f) {
    if (!f) {
      if (c.asleep) { c.bed.setHidden_(true); c.zzz.setHidden_(true); c.view.setAlpha_(1); c.asleep = false; }
      return;
    }
    if (!c.bed) {
      c.bed = picture('sleep'); c.zzz = picture('sleep-z');
      overlay.addSubview_(c.bed); overlay.addSubview_(c.zzz);
    }
    const side = clamp(size * 0.57, 22, 88);
    if (!c.asleep) {
      c.bed.setBounds_([0, 0, size * 1.08, size * 0.73]); c.bed.setCenter_([c.x, c.y + size * 0.13]);
      c.zzz.setBounds_([0, 0, side, side]); c.bed.setHidden_(false); c.zzz.setHidden_(false); c.asleep = true; c.sleptAt = -Infinity;
    }
    if (T - c.sleptAt < 66) return;
    c.sleptAt = T;
    const cycle = ((T + c.id * 370) % 2050) / 2050, breath = (0.5 - 0.5 * Math.cos(T / 440)) * 0.038 * f;
    c.bed.setAlpha_(f); c.view.setAlpha_(1 - f);
    c.bed.setTransform_([c.face * (1 + breath * 0.5), 0, 0, 0.93 + 0.07 * f + breath, 0, 0]);
    c.zzz.setAlpha_(f * wave(cycle));
    c.zzz.setCenter_([clamp(c.x + c.face * size * (0.32 + 0.11 * wave(cycle)), area[0] + side / 2, area[0] + area[2] - side / 2),
      Math.max(area[1] + side / 2, c.y - size * (0.47 + 0.25 * ease(cycle)))]);
  }

  // ---------- icons ----------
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
  function inDock(icon) {
    const types = [klass('SBDockView'), klass('SBFloatingDockView')];
    for (let v = icon, depth = 0; v && depth < 24; depth++) {
      if (types.some(t => isKind(v, t)) || read(v, 'isJittering')) return true;
      if (v === host || !has(v, 'superview')) break;
      v = v.superview();
    }
    return false;
  }
  // Reads icon positions a few at a time, so one tick never does much work.
  function scanIcons(T) {
    if (!scan) {
      const needed = config.drag || config.dock || config.mode === 'Aisles' || (config.shade && !shadeBroken);
      if (!needed || pageMoving || T - scanAt < 2500) return;
      scanAt = T;
      scan = { icons: list('SBIconView', 176).concat(list('SBFolderIconView', 32)), i: 0, window: host.window(),
        landings: [], ledges: [], walls: [], shades: [], apps: [], dockCount: 0, seen: new Set(), folder: klass('SBFolderIcon'), app: klass('SBApplicationIcon') };
    }
    const end = Math.min(scan.icons.length, scan.i + 8);
    while (scan.i < end) {
      const icon = scan.icons[scan.i++];
      if (!icon || !same(icon.window(), scan.window) || !visible(icon)) continue;
      const model = read(icon, 'icon');
      const isApp = !!read(model, 'isApplicationIcon') || !!read(model, 'applicationBundleID') || isKind(model, scan.app);
      const isFolder = !isApp && !!(read(model, 'isFolderIcon') || isKind(model, scan.folder));
      const art = (isApp || isFolder) && (read(icon, '_iconImageView') || read(icon, 'iconImageView') || read(icon, 'folderIconImageView'));
      const found = inOverlay(art || icon);
      if (!found) continue;
      const { r, b } = found, key = r.map(v => Math.round(v / 4)).join();
      if (scan.seen.has(key)) continue;
      scan.seen.add(key);
      scan.walls.push(r);
      if (!isApp && !isFolder) continue;
      const docked = config.dock && inDock(icon);
      if (docked) scan.dockCount++;
      if (r[2] >= 20 && r[3] >= 20 && r[2] <= 128 && r[3] <= 128) {
        scan.landings.push({ icon, r });
        if (config.dock && !docked) scan.ledges.push(r);
      }
      if (isApp && art && docked) scan.apps.push({ icon, art, r });
      if (isApp && art && config.shade && !shadeBroken) scan.shades.push({ under: art, r, b });
    }
    if (scan.i < scan.icons.length) return;
    // Keep existing corner views when the same artwork is found again.
    const next = scan.shades.map(s => {
      const old = shades.find(o => same(o.under, s.under));
      if (old) { old.r = s.r; if (old.view && old.b.join() !== s.b.join()) old.view.setFrame_(s.b); old.b = s.b; return old; }
      return { ...s, view: null, alpha: 0 };
    });
    for (const o of shades) if (o.view && !next.includes(o)) o.view.removeFromSuperview();
    shades = next; landings = scan.landings; ledges = scan.ledges; walls = scan.walls; dockApps = scan.apps; dockCount = scan.dockCount; scan = null;
    for (const c of cats) if (c.seat) {
      const item = landings.find(o => same(o.icon, c.seat));
      if (!item) unseat(c);
      else { [c.x, c.y] = seatPoint(item.r); if (!c.move) c.view.setCenter_([c.x, c.y]); }
    }
  }
  function clearShades() {
    for (const s of shades) if (s.view) s.view.removeFromSuperview();
    shades = []; scan = null; scanAt = -Infinity;
  }
  function paintShades() {
    if (!config.shade || shadeBroken || pageMoving) return;
    try {
      const spots = cats.map(c => where(c));
      for (const s of shades) {
        const [l, t, w, h] = s.r;
        let d = Infinity;
        for (const p of spots) d = Math.min(d, Math.hypot(Math.max(0, Math.abs(p[0] - l - w / 2) - w / 2), Math.max(0, Math.abs(p[1] - t - h / 2) - h / 2)));
        const alpha = Math.round(Math.max(0, 1 - d / config.radius) ** 1.55 * 12) / 16;
        if (alpha === s.alpha) continue;
        if (!s.view) {
          const v = picture('corners');
          v.setTag_(SHADE_TAG); v.setContentMode_(0); v.setFrame_(s.b); v.setClipsToBounds_(true);
          v.layer().setCornerRadius_(Math.min(s.b[2], s.b[3]) * 0.23);
          v.layer().setCornerCurve_('continuous');
          const leftover = s.under.viewWithTag_(SHADE_TAG);
          if (leftover) leftover.removeFromSuperview();
          s.under.addSubview_(v); whenGone(v, 'setHidden:', 1);
          s.view = v;
        }
        s.view.setAlpha_(alpha); s.alpha = alpha;
      }
    } catch (error) {
      shadeBroken = true; clearShades();
      log('Tilcayo: icon shading unavailable:', String(error));
    }
  }

  // ---------- sitting and dragging ----------
  const seatPoint = r => [clamp(r[0] + r[2] / 2, points[0], points[1]), clamp(r[1] - size * 0.465, points[2], points[3])];
  function findSeat(p) {
    let best = null, score = Infinity;
    for (const item of landings) {
      const [l, t, w, h] = item.r, s = seatPoint(item.r);
      if (p[0] < l - 7 || p[0] > l + w + 7 || p[1] < s[1] - Math.max(15, size * 0.23) || p[1] > t + h * 0.46 || !visible(item.icon)) continue;
      const d = gap(p, s);
      if (d < score) { best = item; score = d; }
    }
    return best;
  }
  function unseat(c) {
    c.seat = null;
    if (config.dock) toDock(c); else { halt(c); set(c, 'idle', 60); }
  }
  function drop(c, perch) {
    c.dropAt = now(); c.tilt = 0;
    const seat = perch && !pageMoving ? findSeat(c.raw || [c.x, c.y]) : null;
    if (seat) {
      c.seat = seat.icon;
      travel(c, 'seated', [[c.x, c.y], seatPoint(seat.r)], 200);
      c.until = now() + 1e12;
    } else if (config.dock) toDock(c);
    else { set(c, 'idle', 120); c.moodAt = now() + 3800; }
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
    // The cats stay alive; only those relying on moving icons climb down.
    endEat(false); nextEat = 0;
    closeMenu(); scan = null; landings = []; ledges = []; dockApps = [];
    for (const c of cats) {
      c.hops = [];
      if (c.seat) unseat(c);
      else if (config.dock && (c.state === 'perch' || c.state === 'wall' || c.state === 'eat' || c.state === 'eatGo' || (c.state === 'hop' && (c.next === 'perch' || c.next === 'wall' || c.next === 'flipDock')))) toDock(c);
    }
  }

  // ---------- main loop ----------
  function tick() {
    refreshSettings();
    checkPages();
    if (config.dock) {
      if (!findDock()) { endEat(false); if (frozenAt === null) { freeze(); overlay.setHidden_(true); clearShades(); } return; }
      if (frozenAt !== null) resume();
    }
    const T = now();
    for (const c of cats) {
      if (config.dock && !c.placed) { [c.x, c.y] = dockPoint(c, mix(dock.left, dock.right, (0.5 + c.id * 0.23) % 1)); c.view.setCenter_([c.x, c.y]); set(c, 'idle', 150 + c.id * 240); }
      c.placed = true;
      if (c.state === 'seated' && c.move && T >= c.move.t0 + c.move.ms) { [c.x, c.y] = along(c.move, T); c.move = null; c.view.setCenter_([c.x, c.y]); }
      if (c.state !== 'grab') {
        if (c.move && c.state !== 'seated') [c.x, c.y] = along(c.move, T);
        if (T >= c.until) finish(c);
        else if (!config.dock) mood(c, T);
        else if ((c.state === 'walk' || c.state === 'rest' || c.state === 'idle') && Math.abs(c.y - dock.y) > 5) toDock(c); // the Dock moved
      }
      draw(c, T);
      if (eat && eat.cat === c) updateEat(T);
    }
    if (T - scanAt >= 2500 || scan) scanIcons(T);
    if (T - shadeAt >= 150) { shadeAt = T; paintShades(); }
  }
  function mood(c, T) {
    if (c.state === 'dash' && T >= c.dashUntil) { halt(c); roam(c); return; }
    if (c.state !== 'walk' || !config.moods || config.mode === 'DVD' || T < c.moodAt) return;
    halt(c); c.moodAt = T + between(6000, 11000);
    if (random() < 0.6) set(c, 'stretch', 650);
    else { c.dashUntil = T + between(850, 1400); roam(c); }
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
    const side = Math.min(SIDE * config.scale / 100, bounds[2], bounds[3]);
    const safe = root.safeAreaInsets();
    const pad = config.mode !== 'DVD' && Array.isArray(safe) && safe.length === 4 && safe.every(Number.isFinite) ? safe : [0, 0, 0, 0];
    const h = side / 2;
    const next = [bounds[0] + pad[1] + h, bounds[0] + bounds[2] - pad[3] - h, bounds[1] + pad[0] + h, bounds[1] + bounds[3] - pad[2] - h];
    next[1] = Math.max(next[0], next[1]); next[3] = Math.max(next[2], next[3]);
    const old = points, oldArea = area, resized = side !== size, changed = !old || resized || next.some((v, i) => v !== old[i]);
    area = bounds; points = next; size = side;
    if (!changed) return true;
    // Rotation or a new size: carry every cat to the matching spot.
    const rotated = oldArea && bounds.some((v, i) => v !== oldArea[i]);
    endEat(false); dockApps = []; nextEat = 0;
    for (const c of cats) {
      if (c.state !== 'grab') halt(c);
      if (rotated) { c.x *= bounds[2] / oldArea[2]; c.y *= bounds[3] / oldArea[3]; }
      c.x = clamp(c.x, next[0], next[1]); c.y = clamp(c.y, next[2], next[3]);
      if (resized) c.view.setBounds_([0, 0, side, side]);
      c.view.setCenter_([c.x, c.y]);
      if (c.state !== 'grab' && c.state !== 'seated') set(c, 'idle', 80);
      c.asleep = false;
      if (c.bed) { c.bed.setHidden_(true); c.zzz.setHidden_(true); c.view.setAlpha_(1); }
    }
    dockAt = -Infinity; clearShades(); landings = []; ledges = []; walls = [];
    return true;
  }
  function resume() {
    thaw();
    overlay.setHidden_(false);
    for (const c of cats) animate(c); // iOS drops animations while hidden
    scanAt = -Infinity;
  }
  function pause() {
    if (!running) return;
    running = false;
    if (stopTick) { stopTick(); stopTick = null; }
    endEat(false); nextEat = 0;
    closeMenu();
    for (const c of cats) if (c.state === 'grab') guarded(() => drop(c, false));
    touch = null;
    freeze();
    guarded(clearShades);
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
    let moved = false;
    if (!same(root, host) || !same(overlay.superview(), root)) {
      overlay.removeFromSuperview();
      root.addSubview_(overlay);
      host = root; pager = null; pageMoving = false; moved = true;
    }
    if (!layout(root)) { pause(); return false; }
    if (!pager) { try { pager = locatePager(root, controller); } catch (_) {} }
    syncCats();
    if (!running) {
      running = true;
      dockAt = -Infinity; dockSeen = Date.now(); pageAt = -Infinity;
      if (!config.dock) resume();
      stopTick = every(1 / FPS, () => guarded(tick));
    } else if (moved && frozenAt === null) for (const c of cats) animate(c);
    if (!ready) { ready = true; log('Tilcayo 2.2: Home Screen overlay ready'); }
    return true;
  }
  function guarded(fn) {
    try { fn(); }
    catch (error) {
      // Log and carry on: one bad call must never restart the cats.
      if (lastError !== String(error)) { lastError = String(error); failures++; log('Tilcayo:', lastError); }
      if (failures >= 5) { try { pause(); } catch (_) {} }
    }
  }
  function enterHome() {
    for (const delay of [0, 0.05, 0.15, 0.35]) after(delay, () => guarded(() => { if (enabled && !running) probe(); }));
  }

  // ---------- "Star on GitHub" card ----------
  function closeMenu() {
    if (menu) menu.view.removeFromSuperview();
    menu = null;
  }
  function label(frame, value, fontSize, bold, color) {
    const v = cls('UILabel').alloc().initWithFrame_(frame);
    v.setText_(value);
    v.setTextColor_(color);
    const fonts = cls('UIFont');
    v.setFont_(bold ? fonts.boldSystemFontOfSize_(fontSize) : fonts.systemFontOfSize_(fontSize));
    return v;
  }
  function showMenu(p) {
    if (!area || area[2] < 220 || area[3] < 120) return false;
    closeMenu();
    const w = 214, h = 58, colors = cls('UIColor');
    const color = (r, g, b, a = 1) => colors.colorWithRed_green_blue_alpha_(r, g, b, a);
    const left = clamp(p[0] - w / 2, area[0] + 10, area[0] + area[2] - w - 10);
    const top = clamp(p[1] > area[1] + h + 70 ? p[1] - h - size * 0.65 : p[1] + size * 0.65, area[1] + 10, area[1] + area[3] - h - 10);
    const card = cls('UIView').alloc().initWithFrame_([left, top, w, h]);
    card.setBackgroundColor_(color(0.07, 0.08, 0.1, 0.94));
    card.layer().setCornerRadius_(20);
    try {
      card.layer().setCornerCurve_('continuous');
      card.layer().setShadowOpacity_(0.35); card.layer().setShadowRadius_(14); card.layer().setShadowOffset_([0, 6]);
    } catch (_) {}
    const badge = label([9, 9, 40, 40], '★', 23, true, color(0.2, 0.14, 0));
    badge.setTextAlignment_(1);
    badge.setBackgroundColor_(color(1, 0.8, 0.22));
    badge.layer().setCornerRadius_(13); badge.setClipsToBounds_(true);
    card.addSubview_(badge);
    card.addSubview_(label([59, 10, 130, 20], 'Star on GitHub', 15, true, colors.whiteColor()));
    card.addSubview_(label([59, 30, 130, 17], 'VityaIG1/VityaRepo', 11, false, color(1, 1, 1, 0.55)));
    card.addSubview_(label([w - 23, 18, 14, 20], '›', 22, false, color(1, 1, 1, 0.45)));
    overlay.addSubview_(card);
    try {
      const pop = cls('CAKeyframeAnimation').animationWithKeyPath_('transform.scale');
      pop.setValues_([0.6, 1.06, 0.98, 1]); pop.setDuration_(0.32);
      card.layer().addAnimation_forKey_(pop, 'Tilcayo.pop');
    } catch (_) {}
    const mine = { view: card, frame: [left, top, w, h], pressed: false };
    menu = mine;
    after(4.5, () => guarded(() => { if (menu === mine && !mine.pressed) closeMenu(); }));
    return true;
  }
  function openRepo() {
    const url = cls('NSURL').URLWithString_(REPO);
    if (!url) return;
    // Ask asynchronously: the call returns at once, so the Home Screen never waits for Safari.
    try {
      const app = cls('UIApplication').sharedApplication();
      if (app && has(app, 'openURL:options:completionHandler:')) {
        const options = read(cls('NSDictionary'), 'dictionary') || {};
        app.openURL_options_completionHandler_(url, options, null);
        // Some builds ignore this request from SpringBoard: fall back if the Home Screen is still in front.
        after(1.0, () => guarded(() => { if (enabled && home()) slowOpen(url); }));
        return;
      }
    } catch (_) {}
    slowOpen(url);
  }
  function slowOpen(url) {
    try {
      const workspace = read(klass('LSApplicationWorkspace'), 'defaultWorkspace');
      if (has(workspace, 'openURL:') && workspace.openURL_(url)) return;
    } catch (_) {}
    try {
      const app = cls('UIApplication').sharedApplication();
      if (has(app, 'applicationOpenURL:')) app.applicationOpenURL_(url);
    } catch (_) {}
  }

  // ---------- touches ----------
  function react(c) {
    const T = now();
    if (c.state === 'doze' || c.state === 'sleep') { set(c, 'wake', 880); return; }
    if (c.state === 'wake' || c.state === 'hop' || c.state === 'flip' || c.state === 'flipDock' || c.state === 'wall' || c.state === 'seated' || c.state === 'eat' || c.state === 'eatGo') return;
    c.hopAt = T;
    if (config.dock) { halt(c); set(c, 'play', 500); }
    else { halt(c); c.dashUntil = T + 1000; roam(c); }
  }
  function release(perch) {
    if (touch && touch.grabbed) drop(touch.cat, perch);
    touch = null;
  }
  // Returns true only for touches on the GitHub card; everything else passes through.
  function onTouch(window, event) {
    if (!enabled || !running || frozenAt !== null || !event || event.type() !== 0 || !same(window, host.window())) return false;
    const all = event.allTouches();
    if (!all || all.count() !== 1) { release(false); return false; }
    const finger = all.anyObject(), phase = finger.phase();
    const p = finger.locationInView_(overlay);
    if (!Array.isArray(p) || !p.every(Number.isFinite)) return false;
    if (menu) {
      const [l, t, w, h] = menu.frame, inside = p[0] >= l && p[0] <= l + w && p[1] >= t && p[1] <= t + h;
      if (phase === 0) {
        if (inside) { menu.pressed = true; menu.view.setAlpha_(0.7); return true; }
        closeMenu();
      } else if (menu.pressed) {
        if (phase === 3) { closeMenu(); if (inside) after(0.02, () => guarded(openRepo)); }
        else if (phase === 4) closeMenu();
        return true;
      }
    }
    if (phase === 0) {
      release(false);
      let cat = null, best = Infinity;
      for (const c of cats) {
        const q = where(c), d = gap(p, q);
        if (d < best && Math.hypot((p[0] - q[0]) / (size * 0.5), (p[1] - q[1] - size * 0.08) / (size * 0.47)) <= 1) { cat = c; best = d; }
      }
      if (!cat) return false;
      const mine = touch = { cat, p: p.slice(), last: p.slice(), at: Date.now(), t: Date.now(), moved: false, held: false, grabbed: false };
      after(0.35, () => guarded(() => {
        if (touch === mine && !mine.moved && running && !pageMoving && showMenu(mine.p)) mine.held = true;
      }));
    } else if (touch && phase === 4) release(false);
    else if (touch && (phase === 1 || phase === 3)) {
      const c = touch.cat;
      if (!touch.held && gap(p, touch.p) > 7) touch.moved = true;
      if (!touch.held && touch.moved && config.drag && !touch.grabbed) {
        const q = where(c);
        touch.offset = [q[0] - touch.p[0], q[1] - touch.p[1]];
        touch.grabbed = true;
        if (eat && eat.cat === c) endEat(false);
        c.move = null; [c.x, c.y] = q; c.seat = null; c.hops = []; c.hopAt = -Infinity;
        animate(c);
        set(c, 'grab', 1e12);
      }
      if (touch.grabbed) {
        const t = Date.now();
        c.tilt = clamp((p[0] - touch.last[0]) * 1.35 / clamp(t - touch.t, 9, 80), -0.54, 0.54);
        touch.last = p.slice(); touch.t = t;
        c.raw = [p[0] + touch.offset[0], p[1] + touch.offset[1]];
        c.x = clamp(c.raw[0], points[0], points[1]); c.y = clamp(c.raw[1], points[2], points[3]);
        c.view.setCenter_([c.x, c.y]);
        if (Math.abs(c.tilt) > 0.04) c.face = c.dx = Math.sign(c.tilt);
      }
      if (phase === 3) {
        if (!touch.grabbed && !touch.held && !touch.moved && config.tap && Date.now() - touch.at <= 400) react(c);
        release(true);
      }
    }
    return false;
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
      catch (_) { try { release(false); } catch (_) {} touch = null; }
      return orig();
    });
  } catch (error) { log('Tilcayo: touch unavailable:', String(error)); }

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
    clearShades();
    if (overlay) overlay.removeFromSuperview();
  }));
  guarded(start);
})();
