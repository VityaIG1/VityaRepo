// Tilcayo 1.2 — a touch-transparent Home Screen overlay. It never changes scenes or icon frames.
(() => {
  const ART = /* TILCAYO_ASSETS */ {};
  const SIDE = 64, TICK = 0.02, SHADE_TAG = 0x544c4359;
  const PATH_KEY = 'Tilcayo.position', PATH_STEP = 0.06, PATH_SAMPLES = 7, PATH_REFRESH = 140;
  const WALK = ['walk-0', 'walk-1', 'walk-0', 'walk-2'];
  const MODES = ['Patrol', 'DVD', 'Wander', 'Aisles'];
  const app = () => cls('UIApplication').sharedApplication();
  const has = (obj, sel) => !!obj && !!obj.call('respondsToSelector:', sel);
  const same = (a, b) => !!a && !!b && (a === b || !!a.isEqual_(b));
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const rect = a => Array.isArray(a) && a.length === 4 && a.every(Number.isFinite) && a[2] > 0 && a[3] > 0;
  let enabled = true, inApp = false, overlay, cat, host, area, points, animation, probeTimer, previous, started;
  let entries = [], images = Object.create(null), config, lastError = '', ready = false, face = 0, imageName = '', iconScanned = null;
  let failures = 0, shadeBroken = false, scan = null, size = 0, homeRetry = 0;
  let layer, keyframeClass, valueClass, nativeMotion = false, pathAt = -Infinity, shadeAt = -Infinity;
  let x = 0, y = 0, dx = 1, dy = 0, turnAt = 0, lane = 0, phase = 0, seed = 0x544c4359;

  let obstacles = [], route = [], routeI = 0, routeAt = 0, dock = null, dockAt = -Infinity;
  let state = 'walk', stateAt = 0, until = 0, nextMood = 0, jumpAt = -Infinity, trailColorUntil = 0, palette = 0;
  let footprints = [], trailAt = 0, lastPrint = null, trailIndex = 0, lastPose = '', touch = null, pawBroken = false;
  const flag = (key, fallback = true) => {
    const value = textPref(key);
    return value ? !/^(false|0|no|off)$/i.test(value) : fallback;
  };

  function textPref(key) {
    const raw = pref(key);
    return raw == null ? '' : String(raw).trim();
  }
  function option(key, fallback, min, max) {
    const raw = textPref(key), n = raw === '' ? fallback : Number(raw);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  }
  function settings() {
    const raw = textPref('mode').toLowerCase();
    const mode = MODES.find(m => m.toLowerCase() === raw) || (/^[0-3]$/.test(raw) ? MODES[Number(raw)] : 'Patrol');
    const next = { mode, speed: option('speed', 80, 20, 800), gait: option('gait', 8, 2, 24),
      scale: option('scale', 100, 30, 350), shade: flag('shade'), radius: option('radius', 100, 45, 240),
      moods: flag('moods'), dock: flag('dock'), paws: flag('paws'), tap: flag('tap'), corner: flag('corner') };
    if (config && Object.keys(next).every(key => config[key] === next[key])) return false;
    if (!config || mode !== config.mode) {
      dx = x < ((points ? points[0] + points[1] : 0) / 2) ? 1 : -1;
      dy = mode === 'DVD' ? 0.72 : 0;
      lane = 0; turnAt = 0; clearIcons(); state = 'walk'; nextMood = 0;
    }
    if (!next.shade || !config || next.shade !== config.shade) clearIcons();
    if (!next.paws) clearPaws();
    if (!config || next.paws !== config.paws) pawBroken = false;
    if (!next.moods && state !== 'walk' && state !== 'dash') { state = 'walk'; resetRoute(); }
    if (!next.dock && state === 'toDock') { state = 'walk'; resetRoute(); }
    config = next;
    pathAt = shadeAt = -Infinity;
    failures = 0; shadeBroken = false;
    return true;
  }
  function image(name) {
    if (!images[name]) {
      if (!ART[name]) throw new Error('missing packaged image ' + name);
      const data = cls('NSData').alloc().initWithBase64EncodedString_options_(ART[name], 0);
      const value = data && cls('UIImage').imageWithData_(data);
      if (!value) throw new Error('could not load ' + name);
      images[name] = value;
    }
    return images[name];
  }
  function clearIcons() {
    for (const entry of new Set([...entries, ...(scan ? scan.fresh : [])])) if (entry.shade) entry.shade.removeFromSuperview();
    entries = [];
    scan = null;
    iconScanned = null;
    obstacles = [];
    resetRoute();
  }
  function hide() {
    if (animation) { animation(); animation = null; }
    if (overlay) overlay.setHidden_(true);
    if (nativeMotion) layer.removeAnimationForKey_(PATH_KEY);
    pathAt = shadeAt = -Infinity;
    if (entries.length || scan) clearIcons();
    clearPaws(); touch = null; dockAt = -Infinity;
  }
  function home() {
    const a = app();
    const canReadFront = has(a, 'accessibilityFrontMostApplication');
    if (canReadFront) {
      const front = a.accessibilityFrontMostApplication();
      if (front && (!has(front, 'bundleIdentifier') || String(front.bundleIdentifier()) !== 'com.apple.springboard')) return null;
    } else if (inApp) return null;
    const managerClass = cls('SBLockScreenManager');
    const lock = has(managerClass, 'sharedInstance') && managerClass.sharedInstance();
    if (has(lock, 'isUILocked') && lock.isUILocked()) return null;
    const manager = has(a, 'windowSceneManager') && a.windowSceneManager();
    const scene = has(manager, 'embeddedDisplayWindowScene') && manager.embeddedDisplayWindowScene();
    const shell = has(scene, 'homeScreenController') && scene.homeScreenController();
    const controller = has(shell, 'homeScreenViewController') && shell.homeScreenViewController();
    const root = has(controller, 'viewIfLoaded') && controller.viewIfLoaded();
    return root && !root.isHidden() && root.window() ? root : null;
  }
  function install(root) {
    if (!overlay) {
      overlay = cls('UIView').alloc().initWithFrame_(root.bounds());
      overlay.setUserInteractionEnabled_(false);
      overlay.setAccessibilityElementsHidden_(true);
      overlay.setAutoresizingMask_(18);
      overlay.setClipsToBounds_(true);
      cat = cls('UIImageView').alloc().initWithImage_(image('walk-0'));
      cat.setUserInteractionEnabled_(false);
      cat.setContentMode_(1);
      overlay.setHidden_(true);
      overlay.addSubview_(cat);
      whenGone(overlay, 'setHidden:', 1);
      try {
        layer = cat.layer(); keyframeClass = cls('CAKeyframeAnimation'); valueClass = cls('NSValue');
        nativeMotion = has(layer, 'addAnimation:forKey:') && has(layer, 'removeAnimationForKey:') &&
          has(keyframeClass, 'animationWithKeyPath:') && has(valueClass, 'valueWithCGPoint:');
      } catch (_) { nativeMotion = false; }
    }
    if (!same(root, host) || !same(overlay.superview(), root)) {
      overlay.removeFromSuperview();
      root.addSubview_(overlay);
      host = root;
      clearIcons();
    }
  }
  function range(low, high, inset) {
    return low + inset > high - inset ? [(low + high) / 2, (low + high) / 2] : [low + inset, high - inset];
  }
  function bounce(pos, velocity, low, high) {
    const span = high - low;
    if (span <= 0) return [low, velocity];
    if (pos === low) return [low, Math.abs(velocity)];
    if (pos === high) return [high, -Math.abs(velocity)];
    if (pos > low && pos < high) return [pos, velocity];
    const wrapped = ((pos - low) % (2 * span) + 2 * span) % (2 * span);
    if (wrapped === 0) return [low, Math.abs(velocity)];
    if (wrapped === span) return [high, -Math.abs(velocity)];
    return wrapped < span ? [low + wrapped, velocity] : [high - (wrapped - span), -velocity];
  }
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function resetRoute() { route = []; routeI = 0; routeAt = 0; }
  function dockPosition(now) {
    if (now - dockAt < 2200) return dock;
    dockAt = now; dock = null;
    try {
      for (const type of ['SBDockView', 'SBFloatingDockView']) {
        for (const v of views(type)) {
          if (!v || v.isHidden() || !same(v.window(), host.window())) continue;
          const b = overlay.call('convertRect:fromView:', v.bounds(), v);
          if (!rect(b) || b[1] < area[1] + area[3] * 0.5 || b[1] >= area[1] + area[3]) continue;
          dock = [clamp(b[0] + b[2] / 2, points[0], points[1]), clamp(b[1] + Math.min(b[3] * .35, 21), points[2], points[3])];
          return dock;
        }
      }
    } catch (_) {}
    return null;
  }
  function stateTo(value, now, duration) {
    state = value; stateAt = now; until = now + duration; pathAt = -Infinity; resetRoute();
  }
  function mood(now) {
    if (state === 'toDock' && now < until && route.length && routeI >= route.length) {
      stateTo('sleep', now, 6500 + random() * 2500); return;
    }
    if (state !== 'walk' && now >= until) {
      const wake = state === 'sleep';
      const dash = state === 'stretch' && until - stateAt === 420;
      stateTo(wake ? 'stretch' : dash ? 'dash' : 'walk', now, wake ? 650 : dash ? 1050 : 0);
      nextMood = now + 5800 + random() * 4000;
      return;
    }
    if (state !== 'walk' || config.mode === 'DVD' || !config.moods) return;
    if (!nextMood) nextMood = now + 4500;
    if (now < nextMood) return;
    const roll = random();
    if (roll < .4 && config.dock && dockPosition(now)) stateTo('toDock', now, 6500);
    else if (roll < .72) stateTo('stretch', now, 650);
    else stateTo('dash', now, 850 + random() * 550);
  }
  function intersects(a, b, r) {
    let low = 0, high = 1;
    for (let i = 0; i < 2; i++) {
      const delta = b[i] - a[i];
      if (!delta) { if (a[i] <= r[i] || a[i] >= r[i+2]) return false; continue; }
      let u = (r[i] - a[i]) / delta, v = (r[i+2] - a[i]) / delta;
      if (u > v) [u, v] = [v, u];
      low = Math.max(low, u); high = Math.min(high, v);
      if (low >= high) return false;
    }
    return true;
  }
  function planPath(origin, destination, bounds, boxes, clearance) {
    // Include icon and widget edges in the grid so narrow gaps aren't skipped.
    const [l, r, t, b] = bounds;
    const walls = boxes.map(a => [a[0]-clearance, a[1]-clearance, a[0]+a[2]+clearance, a[1]+a[3]+clearance]);
    const X = [l, r, origin[0]], Y = [t, b, origin[1]];
    if (destination) { X.push(destination[0]); Y.push(destination[1]); }
    for (const w of walls) {
      X.push(clamp(w[0], l, r), clamp(w[2], l, r));
      Y.push(clamp(w[1], t, b), clamp(w[3], t, b));
    }
    const axes = (v, first, last, at) => {
      for (let k = first + 24; k < last; k += 24) v.push(k);
      const exact = [...new Set(v)].sort((a,b) => a-b);
      if (exact.length <= 58) return exact;
      return [...new Set([first, last, at, ...exact.filter((_, i) => i % Math.ceil(exact.length / 54) === 0)])].sort((a,b) => a-b);
    };
    const xs = axes(X, l, r, origin[0]), ys = axes(Y, t, b, origin[1]), cols = xs.length, count = cols * ys.length;
    const xy = i => [xs[i % cols], ys[Math.floor(i / cols)]];
    const inside = (p, w) => p[0] > w[0] && p[0] < w[2] && p[1] > w[1] && p[1] < w[3];
    const start = xs.indexOf(origin[0]) + ys.indexOf(origin[1]) * cols;
    const blocked = Array.from({ length: count }, (_, i) => walls.some(w => inside(xy(i), w)));
    const parent = Array(count).fill(-1), queue = [start]; parent[start] = start;
    const d = p => destination ? Math.hypot(p[0]-destination[0], p[1]-destination[1]) : Math.hypot(p[0]-origin[0], p[1]-origin[1]);
    let best = start, score = d(origin);
    for (let j = 0; j < queue.length; j++) {
      const i = queue[j], a = xy(i), k = i % cols;
      const next = [k > 0 ? i-1 : -1, k < cols-1 ? i+1 : -1, i-cols, i+cols];
      // Switching modes can leave the cat inside a padded icon. Connect to
      // the first clear point in each direction, never through another icon.
      if (i === start && blocked[start]) {
        const moves = [-1,1,-cols,cols];
        for (let n = 0; n < moves.length; n++) {
          let v = next[n];
          while (v >= 0 && v < count && (n >= 2 || Math.floor(v/cols) === Math.floor(i/cols)) && blocked[v]) v += moves[n];
          next[n] = n < 2 && Math.floor(v/cols) !== Math.floor(i/cols) ? -1 : v;
        }
      }
      for (const id of next) {
        if (id < 0 || id >= count || parent[id] !== -1 || blocked[id]) continue;
        const p = xy(id);
        if (walls.some(w => intersects(a,p,w) && !(i === start && inside(a,w)))) continue;
        parent[id] = i; queue.push(id);
        const dist = d(p);
        const rating = destination ? dist : Math.min(dist, 145) - .36*Math.max(0, dist-145) + Math.sin(id * 2.397) * 13;
        if (destination ? rating < score : rating > score) { best = id; score = rating; }
      }
      if (destination && score < .1) break;
    }
    const path = [];
    for (let i = best; i !== start; i = parent[i]) path.push(xy(i));
    return path.reverse();
  }
  function refreshRoute(now) {
    if (state !== 'toDock' && (config.mode !== 'Aisles' || state === 'sleep' || state === 'stretch')) return;
    if (now < routeAt || (route.length && routeI < route.length)) return;
    const dest = state === 'toDock' ? dock : null;
    if (dest && config.mode !== 'Aisles') route = [dest];
    else if (iconScanned !== null && !scan) {
      const clearance = clamp(size * .22, 5, 20);
      route = planPath([x,y], dest, points, obstacles, clearance);
    }
    routeI = 0; routeAt = now + 450; pathAt = -Infinity;
    if (!route.length && dest) stateTo('walk', now, 0);
  }
  function follow(distance) {
    while (distance > 0.01 && routeI < route.length) {
      const target = route[routeI], mx = target[0] - x, my = target[1] - y, gap = Math.hypot(mx, my);
      if (gap > .01) { dx = mx/gap; dy = my/gap; }
      if (gap <= distance) { x = target[0]; y = target[1]; distance -= gap; routeI++; }
      else { x += dx*distance; y += dy*distance; break; }
    }
  }
  function cornerTime(distance, left, right, top, bottom) {
    if (right <= left || bottom <= top || !dx || !dy) return false;
    const norm = Math.hypot(dx,dy);
    const a = ((dx > 0 ? right-x : x-left)/Math.abs(dx))*norm;
    const b = ((dy > 0 ? bottom-y : y-top)/Math.abs(dy))*norm;
    return a >= 0 && b >= 0 && Math.max(a,b) <= distance + .001 && Math.abs(a-b) <= 2;
  }
  function move(dt, now, predict) {
    const [left, right, top, bottom] = points;
    const distance = dt * config.speed * (state === 'dash' ? 1.75 : state === 'toDock' ? 1.1 : 1);
    if (state === 'sleep' || state === 'stretch') return;
    if (state === 'toDock' || config.mode === 'Aisles') { follow(distance); return; }
    if (!predict && config.mode === 'DVD' && config.corner && now - jumpAt > 600 && cornerTime(distance,left,right,top,bottom)) {
      jumpAt = now; trailColorUntil = now + 1100; palette = (palette+1)%3; pathAt = -Infinity;
    }
    if (config.mode === 'Patrol') {
      const last = dx;
      [x, dx] = bounce(x + dx * distance, dx, left, right);
      if (dx !== last) lane = (lane + 1) % 4;
      const row = top + (bottom - top) * [0.33, 0.55, 0.73, 0.55][lane];
      y += clamp(row - y, -distance * 0.55, distance * 0.55);
    } else {
      if (config.mode === 'Wander' && now >= turnAt) {
        const angle = random() * 2 * Math.PI;
        dx = Math.cos(angle); dy = Math.sin(angle);
        turnAt = now + 900 + random() * 1700;
      }
      const norm = Math.hypot(dx, dy) || 1;
      [x, dx] = bounce(x + dx * distance / norm, dx, left, right);
      [y, dy] = bounce(y + dy * distance / norm, dy, top, bottom);
    }
    x = clamp(x, left, right); y = clamp(y, top, bottom);
  }
  function cacheIcons(now) {
    if (!scan) {
      if (iconScanned !== null && now - iconScanned < 1600) return;
      iconScanned = now;
      const list = views('SBIconView');
      if (!Array.isArray(list)) return;
      scan = { list, window: host.window(), old: new Map(entries.map(e => [e.id, e])), fresh: [], boxes: [], i: 0 };
    }
    const { list, window, old, fresh } = scan;
    const end = Math.min(list.length, scan.i + 4);
    while (scan.i < end && scan.i < 68) {
      const icon = list[scan.i++];
      if (!icon || icon.isHidden() || !same(icon.window(), window)) continue;
      const model = has(icon, 'icon') && icon.icon();
      const isApp = has(model, 'isApplicationIcon') && model.isApplicationIcon();
      const under = (isApp && has(icon, '_iconImageView') && icon._iconImageView()) || (config.mode === 'Aisles' && icon);
      if (!under || under.isHidden()) continue;
      const b = under.bounds();
      if (!rect(b)) continue;
      const r = overlay.call('convertRect:fromView:', b, under);
      if (!rect(r) || r[0] + r[2] <= 0 || r[1] + r[3] <= 0 || r[0] >= area[2] || r[1] >= area[3]) continue;
      if (config.mode === 'Aisles') scan.boxes.push(r);
      if (!isApp || !config.shade || shadeBroken) continue;
      const id = String(under.hash());
      const previous = old.get(id);
      const entry = previous && same(previous.under, under) ? previous : { id, under, opacity: 0 };
      const resized = !entry.bounds || b.some((value, i) => value !== entry.bounds[i]);
      entry.bounds = b;
      entry.cx = r[0] + r[2] / 2; entry.cy = r[1] + r[3] / 2;
      entry.halfW = r[2] / 2; entry.halfH = r[3] / 2;
      if (entry.shade && resized) {
        entry.shade.setFrame_(b);
        entry.shade.layer().setCornerRadius_(Math.min(b[2], b[3]) * 0.23);
      }
      fresh.push(entry);
    }
    if (scan.i < Math.min(list.length, 68)) return;
    const retained = new Set(fresh);
    for (const e of old.values()) if (e.shade && !retained.has(e)) e.shade.removeFromSuperview();
    entries = fresh;
    if (JSON.stringify(obstacles) !== JSON.stringify(scan.boxes)) { obstacles = scan.boxes; resetRoute(); pathAt = -Infinity; }
    scan = null;
  }
  function changeCorners(e, alpha) {
    if (!e.shade && alpha > 0) {
      const v = cls('UIImageView').alloc().initWithImage_(image('corners'));
      v.setTag_(SHADE_TAG);
      v.setFrame_(e.bounds);
      v.setUserInteractionEnabled_(false);
      v.setAccessibilityElementsHidden_(true);
      v.setClipsToBounds_(true);
      v.layer().setCornerRadius_(Math.min(e.bounds[2], e.bounds[3]) * 0.23);
      v.layer().setCornerCurve_('continuous');
      v.setAlpha_(alpha);
      const leftover = e.under.viewWithTag_(SHADE_TAG);
      if (leftover) leftover.removeFromSuperview();
      e.under.addSubview_(v);
      whenGone(v, 'setHidden:', 1);
      e.shade = v;
    } else if (e.shade) e.shade.setAlpha_(alpha);
    e.opacity = alpha;
  }
  function clearPaws() {
    for (const mark of footprints) {
      if (mark.end) mark.view.setHidden_(true);
      mark.end = 0;
    }
    lastPrint = null;
  }
  function drawPaws(now) {
    if (!config.paws || pawBroken || now - trailAt < 65) return;
    trailAt = now;
    for (const mark of footprints) if (mark.end) {
      if (mark.end <= now) { mark.end = 0; mark.view.setHidden_(true); }
      else mark.view.setAlpha_(.7 * (mark.end-now)/1050);
    }
    if (state === 'sleep' || state === 'stretch' || (lastPrint && Math.hypot(x-lastPrint[0], y-lastPrint[1]) < clamp(size*.29, 16, 42))) return;
    const index = trailIndex++ % 12;
    if (!footprints[index]) {
      const view = cls('UIImageView').alloc().initWithImage_(image('paw-0'));
      view.setUserInteractionEnabled_(false); view.setAccessibilityElementsHidden_(true);
      overlay.call('insertSubview:belowSubview:', view, cat);
      whenGone(view, 'setHidden:', 1);
      footprints[index] = { view, end: 0, key: 'paw-0' };
    }
    const mark = footprints[index], key = 'paw-' + (now < trailColorUntil ? palette+1 : 0);
    if (mark.key !== key) { mark.view.setImage_(image(key)); mark.key = key; }
    const width = clamp(size*.20, 7, 22), yaw = (face < 0 ? -.45 : .45)*(index%2 ? .8 : 1.15);
    mark.view.setBounds_([0,0,width,width]);
    mark.view.setCenter_([x-face*size*.22, y+size*(index%2 ? .32 : .42)]);
    mark.view.setTransform_([Math.cos(yaw),Math.sin(yaw),-Math.sin(yaw),Math.cos(yaw),0,0]);
    mark.view.setAlpha_(.7); mark.view.setHidden_(false); mark.end = now+1050; lastPrint = [x,y];
  }
  function center(now) {
    const resting = state === 'sleep' || state === 'stretch';
    const bob = resting ? 0 : Math.abs(Math.sin(phase * Math.PI / 2)) * 2.5 * size / SIDE;
    const j = clamp((now - jumpAt) / 380, 0, 1);
    const hop = Math.sin(j*Math.PI)*(j > 0 && j < 1 ? Math.min(21,size*.27) : 0);
    return [x, Math.max(points[2], y - bob - hop)];
  }
  function advance(dt, time, predict = false) {
    const ox = x, oy = y;
    move(dt, time, predict);
    if (x !== ox || y !== oy) phase = (phase + dt * config.gait * (state === 'dash' ? 1.45 : 1)) % WALK.length;
  }
  function pose(now, direction) {
    let sx = 1, sy = 1, lift = 0;
    if (state === 'sleep') { sx = 1.06; sy = .62 + Math.sin((now-stateAt)/295)*.025; lift = size*.13; }
    else if (state === 'stretch') {
      const q = Math.sin(Math.PI*clamp((now-stateAt)/Math.max(1,until-stateAt),0,1));
      sx += .18*q; sy -= .2*q; lift = size*.07*q;
    }
    const jump = (now-jumpAt)/380;
    if (jump > 0 && jump < 1) { const power = Math.sin(jump*Math.PI); sx -= .11*power; sy += .15*power; }
    const key = [direction, Math.round(sx*100), Math.round(sy*100), Math.round(lift)].join('/');
    if (lastPose !== key) { cat.setTransform_([direction*sx,0,0,sy,0,lift]); lastPose = key; }
    face = direction;
  }
  // Core Animation interpolates positions at display refresh, independently of the JinSB timer.
  function drawPath(now) {
    const saved = [x, y, dx, dy, phase, lane, turnAt, seed, routeI];
    const positions = [center(now)];
    try {
      for (let i = 1; i <= PATH_SAMPLES; i++) {
        const at = now + i * PATH_STEP * 1000;
        advance(PATH_STEP, at, true);
        positions.push(center(at));
      }
    } finally { [x, y, dx, dy, phase, lane, turnAt, seed, routeI] = saved; }
    // Use the last composited position at handoff so a delayed timer cannot cause a jump.
    if (Number.isFinite(pathAt)) {
      try {
        const visible = layer.presentationLayer();
        const p = visible && visible.position();
        if (Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)) {
          positions[0] = [clamp(p[0], points[0], points[1]), clamp(p[1], points[2], points[3])];
        }
      } catch (_) {}
    }
    try {
      const curve = keyframeClass.animationWithKeyPath_('position');
      curve.setValues_(positions.map(p => valueClass.valueWithCGPoint_(p)));
      curve.setCalculationMode_('linear');
      curve.setDuration_(PATH_STEP * PATH_SAMPLES);
      curve.setRemovedOnCompletion_(false);
      curve.setFillMode_('forwards');
      layer.addAnimation_forKey_(curve, PATH_KEY);
      pathAt = now;
    } catch (error) {
      nativeMotion = false;
      try { layer.removeAnimationForKey_(PATH_KEY); } catch (_) {}
      log('Tilcayo: Core Animation unavailable; using timer:', String(error));
    }
  }
  function step(now) {
    if (!points || !enabled || inApp) return;
    // A slow bridge call does not change walking speed; subdivide to keep turns stable.
    const dt = clamp((now - previous) / 1000, 0, PATH_STEP * PATH_SAMPLES);
    previous = now;
    mood(now); refreshRoute(now);
    const n = Math.max(1, Math.ceil(dt / PATH_STEP));
    for (let i = 1; i <= n; i++) advance(dt / n, now - dt * 1000 * (1 - i / n));
    const key = (state === 'sleep' || state === 'stretch') ? WALK[0] : WALK[Math.floor(phase)], direction = Math.abs(dx) < 0.06 ? (face || 1) : dx < 0 ? -1 : 1;
    if (key !== imageName) { cat.setImage_(image(key)); imageName = key; }
    pose(now,direction);
    if (nativeMotion && now - pathAt >= PATH_REFRESH) drawPath(now);
    if (!nativeMotion) cat.setCenter_(center(now));
    try { drawPaws(now); } catch (error) {
      pawBroken = true; log('Tilcayo: paw prints unavailable:', String(error));
      try { clearPaws(); } catch (_) {}
    }
    if ((config.shade || config.mode === 'Aisles') && !shadeBroken && now - shadeAt >= 67) shadeWork(() => {
      shadeAt = now;
      for (const e of config.shade ? entries : []) {
        const d = Math.hypot(Math.max(0, Math.abs(x - e.cx) - e.halfW), Math.max(0, Math.abs(y - e.cy) - e.halfH));
        const strength = Math.round(Math.max(0, 1 - d / config.radius) ** 1.55 * 15) / 20;
        if (e.opacity !== strength) changeCorners(e, strength);
      }
      cacheIcons(now);
    });
  }
  function shadeWork(fn) {
    try { fn(); }
    catch (error) { shadeBroken = true; log('Tilcayo: icon shade disabled:', String(error)); try { clearIcons(); } catch (_) {} }
  }
  function guarded(fn) {
    try { fn(); }
    catch (error) {
      if (lastError !== String(error)) { lastError = String(error); log('Tilcayo:', lastError); }
      failures++;
      try { hide(); } catch (_) {}
    }
  }
  function probe() {
    if (!enabled) return false;
    const changed = settings();
    if (failures >= 3) return false;
    const root = home();
    if (!root) { if (animation) hide(); return false; }
    inApp = false;
    const bounds = root.bounds();
    if (!rect(bounds)) { hide(); return false; }
    const reattach = !same(root, host);
    install(root);
    const resized = !area || bounds.some((value, i) => value !== area[i]);
    if (area && resized) {
      x = (x - area[0]) * bounds[2] / area[2] + bounds[0];
      y = (y - area[1]) * bounds[3] / area[3] + bounds[1];
      clearIcons();
    }
    area = bounds;
    const side = Math.min(SIDE * config.scale / 100, bounds[2], bounds[3]);
    if (size !== side) { size = side; cat.setBounds_([0, 0, size, size]); }
    const safe = root.safeAreaInsets();
    const pad = config.mode !== 'DVD' && Array.isArray(safe) && safe.length === 4 && safe.every(Number.isFinite) ? safe : [0, 0, 0, 0];
    const next = [...range(bounds[0] + pad[1], bounds[0] + bounds[2] - pad[3], size / 2),
      ...range(bounds[1] + pad[0], bounds[1] + bounds[3] - pad[2], size / 2)];
    const layout = !points || next.some((value, i) => value !== points[i]);
    points = next;
    if (layout || reattach) { resetRoute(); dockAt = -Infinity; }
    if (!started) { started = true; x = points[0]; y = points[2] + (points[3] - points[2]) * 0.33; }
    x = clamp(x, points[0], points[1]); y = clamp(y, points[2], points[3]);
    if (!animation || changed || layout || reattach) {
      const now = Date.now();
      previous = now;
      pathAt = -Infinity;
      shadeAt = !animation ? now : -Infinity;
      cat.setCenter_(center(now));
      overlay.setHidden_(false);
      step(now);
    }
    if (!animation) animation = every(TICK, () => guarded(() => step(Date.now())));
    if (!ready) { ready = true; log('Tilcayo 1.2: Home Screen overlay ready', nativeMotion ? '(Core Animation)' : '(timer fallback)'); }
    return true;
  }
  function enterHome() {
    const epoch = ++homeRetry;
    if (probe()) return;
    for (const delay of [0.02, 0.065, 0.14, 0.25, 0.4]) after(delay, () => guarded(() => {
      if (enabled && epoch === homeRetry && probe()) homeRetry++;
    }));
  }
  hook('SpringBoard', 'frontDisplayDidChange:', (self, orig, display) => {
    orig();
    guarded(() => {
      const identifier = has(display, 'bundleIdentifier') ? String(display.bundleIdentifier() || '') : '';
      inApp = !!identifier && identifier !== 'com.apple.springboard';
      if (inApp) { homeRetry++; hide(); }
      else if (enabled) enterHome();
    });
  });
  function react(now) {
    const animateWake = state === 'sleep' || state === 'stretch';
    stateTo('dash', now, animateWake ? 1400 : 1000);
    if (animateWake) stateTo('stretch',now,420);
    jumpAt = now;
  }
  function lookAtTap(window, event) {
    if (!enabled || !animation || !config.tap || !host || !same(window, host.window()) || !event || event.type() !== 0) return;
    const all = event.allTouches();
    if (!all || all.count() !== 1) { touch = null; return; }
    const finger = all.anyObject(), eventPhase = finger.phase();
    if (eventPhase === 4) { touch = null; return; }
    if (eventPhase !== 0 && eventPhase !== 1 && eventPhase !== 3) return;
    const now = Date.now(), p = finger.locationInView_(overlay);
    if (!Array.isArray(p) || p.length !== 2) { touch = null; return; }
    if (eventPhase === 0) {
      let position = center(now);
      if (nativeMotion) { const shown = layer.presentationLayer(), c = shown && shown.position(); if (Array.isArray(c)) position = c; }
      const hit = Math.hypot((p[0]-position[0])/(size*.46), (p[1]-position[1]-size*.08)/(size*.45)) <= 1;
      touch = hit ? [p[0],p[1],now] : null;
    } else if (touch && (Math.hypot(p[0]-touch[0],p[1]-touch[1]) > 10 || now-touch[2] > 400)) touch = null;
    else if (eventPhase === 3 && touch) { touch = null; react(now); }
  }
  try {
    hook('UIWindow', 'sendEvent:', (window, orig, event) => {
      try { lookAtTap(window,event); } catch (_) { touch = null; }
      return orig();
    });
  } catch (error) { log('Tilcayo: tap unavailable:', String(error)); }
  function monitor() { if (!probeTimer) probeTimer = every(0.45, () => guarded(probe)); }
  onPrefs(() => guarded(() => { failures = 0; if (enabled) enterHome(); }));
  onSwitch(value => guarded(() => {
    enabled = !!value;
    homeRetry++;
    if (!enabled) {
      if (probeTimer) { probeTimer(); probeTimer = null; }
      hide();
      if (overlay) overlay.removeFromSuperview();
      return;
    }
    inApp = false; failures = 0;
    monitor(); enterHome();
  }));
  guarded(() => { monitor(); enterHome(); });
})();
