// Tilcayo 1.3 — a touch-transparent Home Screen overlay. It never changes scenes or icon frames.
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

  let obstacles = [], perches = [], route = [], routeI = 0, routeAt = 0, dock = null, dockAt = -Infinity;
  let state = 'walk', stateAt = 0, until = 0, nextMood = 0, nextDock = 0, jumpAt = -Infinity;
  let dockTrip = false, comingBack = false, dockTarget = null, air = null, hops = [], wakeDash = false;
  let lastPose = '', touch = null, bedView, zView, sleepBroken = false, sleepPaint = null, sleepAt = -Infinity;
  const mix = (a, b, t) => a + (b-a)*t;
  const ease = t => { t = clamp(t, 0, 1); return t*t*(3-2*t); };
  const napping = () => state === 'doze' || state === 'sleep' || state === 'wake';
  const still = () => napping() || state === 'dockPause' || state === 'perch' || state === 'stretch';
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
      moods: flag('moods'), dock: flag('dock'), tap: flag('tap'), corner: flag('corner') };
    if (config && Object.keys(next).every(key => config[key] === next[key])) return false;
    if (!config || mode !== config.mode) {
      dx = x < ((points ? points[0] + points[1] : 0) / 2) ? 1 : -1;
      dy = mode === 'DVD' ? 0.72 : 0;
      lane = 0; turnAt = 0; clearIcons(); stopTrip(Date.now()); nextMood = 0;
    }
    if (!next.shade || !config || next.shade !== config.shade) clearIcons();
    if (!next.moods && (state === 'stretch' || state === 'dash')) stateTo('walk', Date.now(), 0);
    if (!next.dock && dockTrip) stopTrip(Date.now());
    if (config && next.dock !== config.dock) { clearIcons(); if (next.dock) nextDock = Date.now() + 1700; }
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
    obstacles = []; perches = [];
    resetRoute();
  }
  function hide() {
    if (animation) { animation(); animation = null; }
    if (overlay) overlay.setHidden_(true);
    if (nativeMotion) layer.removeAnimationForKey_(PATH_KEY);
    pathAt = shadeAt = -Infinity;
    if (entries.length || scan) clearIcons();
    if (bedView) hideSleep();
    touch = null; dockAt = -Infinity;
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
    if (now - dockAt < 1800) return dock;
    dockAt = now; dock = null;
    try {
      for (const type of ['SBDockView', 'SBFloatingDockView']) {
        for (const v of views(type)) {
          if (!v || v.isHidden() || !same(v.window(), host.window())) continue;
          const b = overlay.call('convertRect:fromView:', v.bounds(), v);
          if (!rect(b) || b[1] < area[1] + area[3] * .5 || b[1] >= area[1] + area[3] || b[2] < 48) continue;
          const mid = clamp(b[0]+b[2]/2, points[0], points[1]);
          const inset = Math.min(b[2]*.45, size*.46 + 5);
          const left = Math.min(mid, Math.max(b[0]+inset, points[0]));
          const right = Math.max(mid, Math.min(b[0]+b[2]-inset, points[1]));
          const floor = b[1] + Math.min(26, b[3]*.30);
          dock = { left, right, y: clamp(floor-size*.43, points[2], points[3]), top: b[1] };
          return dock;
        }
      }
    } catch (_) {}
    return null;
  }
  function stateTo(value, now, duration) {
    state = value; stateAt = now; until = now + duration; pathAt = -Infinity; resetRoute();
  }
  function stopTrip(now) {
    dockTrip = comingBack = wakeDash = false;
    dockTarget = air = null; hops = [];
    nextDock = now + 7300 + random()*4200;
    stateTo('walk', now, 0);
  }
  function dockSpot(fraction) { return [mix(dock.left, dock.right, fraction), dock.y]; }
  function approachDock(now) {
    if (!dockPosition(now)) return false;
    dockTrip = true; comingBack = false;
    dockTarget = dockSpot(x < (dock.left+dock.right)/2 ? .10 : .90);
    stateTo('toDock', now, Math.min(47000, 6500 + 1600/config.speed*Math.hypot(x-dockTarget[0],y-dockTarget[1])));
    return true;
  }
  function onDock(now) {
    if (!dock) { stopTrip(now); return; }
    if (comingBack) { stateTo('dockPause',now,1250); return; }
    dockTarget = dockSpot(x < (dock.left+dock.right)/2 ? .76 : .24);
    stateTo('dockWalk',now,4000 + Math.abs(x-dockTarget[0])/Math.min(170,config.speed)*1100);
    route = [dockTarget];
  }
  function makeHops() {
    if (!dock || !perches.length) return [];
    const takeOff = [x,y], land = dockSpot(.5), result = [];
    const span = Math.min(345, Math.max(185, (points[1]-points[0])*.88));
    const dist = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
    let from = takeOff;
    const pool = perches.filter(r => r[1]+r[3]*.65 < dock.top).map(r => [r[0]+r[2]*.5, r[1]-size*.46]);
    for (let i=0; i<3; i++) {
      const candidates = pool.filter(p => p[0]>=points[0] && p[0]<=points[1] && p[1]>=points[2] && p[1]<=points[3] &&
        dist(p,from)>=Math.max(30,size*.47) && dist(p,from)<=span && dist(p,land)<=span*1.07 && !result.includes(p));
      if (!candidates.length) break;
      candidates.sort((a,b)=>dist(a,from)-dist(b,from));
      from = candidates[Math.floor(random()*Math.min(3,candidates.length))]; result.push(from);
    }
    return result.length ? [...result, land] : [];
  }
  function startHop(now) {
    if (!hops.length) { air = null; comingBack = true; onDock(now); return; }
    const to = hops.shift(), from = [x,y], distance = Math.hypot(to[0]-x,to[1]-y);
    const duration = clamp(360+distance/(225+config.speed*.38)*1000,520,1250);
    air = { from, to, height: clamp(size*.30+distance*.10,18,86) };
    if (Math.abs(to[0]-x)>2) dx = Math.sign(to[0]-x);
    stateTo('jump',now,duration);
  }
  function launch(now) {
    hops = makeHops();
    if (!hops.length) return false;
    startHop(now); return true;
  }
  function mood(now) {
    if ((state === 'toDock' || state === 'dockWalk') && route.length && routeI >= route.length && dockTarget &&
        Math.hypot(dockTarget[0]-x,dockTarget[1]-y) <= 2) {
      if (state === 'toDock') onDock(now);
      else stateTo('dockPause',now,1100+random()*1250);
      return;
    }
    if (state !== 'walk' && now >= until) {
      switch (state) {
        case 'dockPause':
          if (comingBack) { stopTrip(now); break; }
          if (random()<.66 || !launch(now)) stateTo('doze',now,950);
          break;
        case 'doze': stateTo('sleep',now,4900+random()*4900); break;
        case 'sleep': stateTo('wake',now,880); break;
        case 'wake': {
          const dash = wakeDash;
          if (!dash && launch(now)) break;
          stopTrip(now);
          if (dash) stateTo('dash',now,1100);
          break;
        }
        case 'jump':
          [x,y] = air.to; air = null;
          if (hops.length) stateTo('perch',now,260+random()*380);
          else { comingBack = true; onDock(now); }
          break;
        case 'perch': startHop(now); break;
        case 'toDock': case 'dockWalk': stopTrip(now); break;
        default:
          stateTo(state === 'stretch' && until-stateAt === 420 ? 'dash' : 'walk', now, state === 'stretch' && until-stateAt === 420 ? 1050 : 0);
          nextMood = now + 5800 + random()*4000;
      }
      return;
    }
    if (state !== 'walk') return;
    if (config.dock && now >= nextDock) {
      if (!approachDock(now)) nextDock = now + 3500;
      else return;
    }
    if (config.mode === 'DVD' || !config.moods) return;
    if (!nextMood) nextMood = now + 4500;
    if (now < nextMood) return;
    if (random() < .62) stateTo('stretch', now, 650);
    else stateTo('dash', now, 850 + random()*550);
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
    if (state !== 'toDock' && (config.mode !== 'Aisles' || (state !== 'walk' && state !== 'dash'))) return;
    if (now < routeAt || (route.length && routeI < route.length)) return;
    const dest = state === 'toDock' ? dockTarget : null;
    if (dest && (config.mode !== 'Aisles' || Math.hypot(dest[0]-x,dest[1]-y) <= 60)) route = [dest];
    else if (iconScanned !== null && !scan) {
      const clearance = clamp(size * .22, 5, 20);
      const boxes = dest && dock ? obstacles.filter(b=>b[1]+b[3]*.65<dock.top) : obstacles;
      route = planPath([x,y], dest, points, boxes, clearance);
      if (dest && !route.length) route = [dest];
    }
    routeI = 0; routeAt = now + 450; pathAt = -Infinity;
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
    if (state === 'jump' && air) {
      const u = ease((jumpPhase(now)-.12)/.76);
      x = mix(air.from[0],air.to[0],u); y = mix(air.from[1],air.to[1],u); return;
    }
    const distance = dt * (state === 'dockWalk' ? Math.min(170,config.speed*.67) : config.speed) * (state === 'dash' ? 1.75 : state === 'toDock' ? 1.1 : 1);
    if (still()) return;
    if (state === 'toDock' || state === 'dockWalk' || config.mode === 'Aisles') { follow(distance); return; }
    if (!predict && config.mode === 'DVD' && config.corner && now - jumpAt > 600 && cornerTime(distance,left,right,top,bottom)) {
      jumpAt = now; pathAt = -Infinity;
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
      scan = { list, window: host.window(), old: new Map(entries.map(e => [e.id, e])), fresh: [], boxes: [], ledges: [], i: 0 };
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
      if (isApp && config.dock) scan.ledges.push(r);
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
    if (JSON.stringify(obstacles) !== JSON.stringify(scan.boxes)) {
      obstacles = scan.boxes;
      if (state === 'walk' || state === 'dash' || state === 'toDock') { resetRoute(); pathAt = -Infinity; }
    }
    perches = scan.ledges;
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
  function hideSleep() {
    if (bedView) bedView.setHidden_(true);
    if (zView) zView.setHidden_(true);
    if (cat) cat.setAlpha_(1);
    sleepPaint = null; sleepAt = -Infinity;
  }
  function sleepBlend(now) {
    if (state === 'sleep') return 1;
    if (state === 'doze') return ease((now-stateAt)/Math.max(1,until-stateAt));
    if (state === 'wake') return 1-ease((now-stateAt)/Math.max(1,until-stateAt));
    return 0;
  }
  function drawSleep(now, direction) {
    if (sleepBroken) return;
    if (!napping()) { if (sleepPaint) hideSleep(); return; }
    if (now-sleepAt < 29) return;
    sleepAt = now;
    try {
      if (!bedView || !zView) {
        const add = name => {
          const v = cls('UIImageView').alloc().initWithImage_(image(name));
          v.setUserInteractionEnabled_(false); v.setAccessibilityElementsHidden_(true);
          v.setContentMode_(1); v.setHidden_(true);
          overlay.addSubview_(v); whenGone(v,'setHidden:',1); return v;
        };
        bedView = add('sleep'); zView = add('sleep-z');
      }
      const f = sleepBlend(now), base = Math.round(f*48)/48, cycle = (now%2050)/2050;
      const zAlpha = Math.max(0,f-.28)/.72 * Math.sin(cycle*Math.PI)**1.2;
      const breath = Math.sin(now/365)*.023*f;
      const side = clamp(size*.57,22,88), previous = sleepPaint, zz = zAlpha >= .015;
      if (!previous || previous.size !== size) {
        bedView.setBounds_([0,0,size*1.08,size*.73]); zView.setBounds_([0,0,side,side]);
      }
      if (!previous || previous.x !== x || previous.y !== y || previous.size !== size) bedView.setCenter_([x,y+size*.13]);
      bedView.setTransform_([direction*(1+breath*.5),0,0,.93+.07*f+breath,0,0]);
      if (!previous || previous.base !== base) { bedView.setAlpha_(base); cat.setAlpha_(1-base); }
      if (!previous || (previous.base===0) !== (base===0)) bedView.setHidden_(base===0);
      if (!previous || previous.zz !== zz) zView.setHidden_(!zz);
      if (zz) {
        zView.setCenter_([clamp(x+size*.06+direction*size*.26, area[0]+side*.5, area[0]+area[2]-side*.5), Math.max(area[1]+side*.5,y-size*.47-cycle*size*.20)]);
        zView.setAlpha_(zAlpha);
      }
      sleepPaint = { x,y,size,base,zz };
    } catch (error) { sleepBroken = true; try { hideSleep(); } catch (_) {} log('Tilcayo: sleep art unavailable:', String(error)); }
  }
  function jumpPhase(now) { return clamp((now-stateAt)/Math.max(1,until-stateAt),0,1); }
  function center(now) {
    if (state === 'jump' && air) {
      const t = clamp((jumpPhase(now)-.12)/.76,0,1);
      const arc = 4*t*(1-t)*air.height;
      return [x, Math.max(points[2],y-arc)];
    }
    const bob = still() ? 0 : Math.abs(Math.sin(phase * Math.PI / 2)) * 2.5 * size / SIDE;
    const j = clamp((now - jumpAt) / 380, 0, 1);
    const hop = Math.sin(j*Math.PI)*(j > 0 && j < 1 ? Math.min(21,size*.27) : 0);
    return [x, Math.max(points[2], y - bob - hop)];
  }
  function advance(dt, time, predict = false) {
    const ox = x, oy = y;
    move(dt, time, predict);
    if (state !== 'jump' && (x !== ox || y !== oy)) phase = (phase + dt * config.gait * (state === 'dash' ? 1.45 : 1)) % WALK.length;
  }
  function pose(now, direction) {
    let sx = 1, sy = 1, lift = 0, tilt = 0;
    if (napping()) {
      const q = sleepBlend(now);
      sx += .19*q; sy -= .38*q; lift += size*.16*q; tilt += .09*direction*q;
      if (state === 'wake') { const stretch = Math.sin(Math.PI*jumpPhase(now)); sx += .23*stretch; sy -= .09*stretch; }
    } else if (state === 'stretch') {
      const q = Math.sin(Math.PI*jumpPhase(now));
      sx += .18*q; sy -= .2*q; lift = size*.07*q;
    } else if (state === 'jump') {
      const p = jumpPhase(now), crouch = Math.sin(Math.PI*clamp(p/.23,0,1));
      const impact = Math.sin(Math.PI*clamp((p-.76)/.24,0,1));
      const flight = Math.sin(Math.PI*clamp((p-.16)/.68,0,1));
      const squash = .25*crouch + .38*impact;
      sx += squash*.95+.22*flight; sy -= squash+.11*flight;
      tilt = direction*.40*flight*(p*2-1);
      lift = size*(squash*.43+.045*flight);
    }
    const jump = (now-jumpAt)/380;
    if (state !== 'jump' && jump > 0 && jump < 1) { const power = Math.sin(jump*Math.PI); sx -= .11*power; sy += .15*power; }
    const key = [direction, Math.round(sx*100), Math.round(sy*100), Math.round(lift), Math.round(tilt*100)].join('/');
    if (lastPose !== key) {
      const a = Math.cos(tilt), b = Math.sin(tilt);
      cat.setTransform_([direction*sx*a,direction*sx*b,-sy*b,sy*a,0,lift]); lastPose = key;
    }
    face = direction;
  }
  // Core Animation interpolates jump and walking positions on the display compositor.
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
    const key = (still() || state === 'jump') ? WALK[0] : WALK[Math.floor(phase)], direction = Math.abs(dx) < 0.06 ? (face || 1) : dx < 0 ? -1 : 1;
    if (key !== imageName) { cat.setImage_(image(key)); imageName = key; }
    pose(now,direction);
    if (nativeMotion && now - pathAt >= PATH_REFRESH) drawPath(now);
    if (!nativeMotion) cat.setCenter_(center(now));
    drawSleep(now,direction);
    if ((config.shade || config.dock || config.mode === 'Aisles') && !shadeBroken && now - shadeAt >= 67) shadeWork(() => {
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
    if (layout || reattach) {
      if (dockTrip) stopTrip(Date.now());
      resetRoute(); dockAt = -Infinity;
    }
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
    if (!ready) { ready = true; log('Tilcayo 1.3: Home Screen overlay ready', nativeMotion ? '(Core Animation)' : '(timer fallback)'); }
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
    if (napping()) {
      if (state !== 'wake') {
        const target = 1-sleepBlend(now);
        let lo=0, hi=1;
        for (let i=0;i<12;i++) { const m=(lo+hi)/2; if (ease(m)<target) lo=m; else hi=m; }
        stateTo('wake',now,880);
        stateAt=now-(lo+hi)*440; until=stateAt+880;
      }
      wakeDash = true; return;
    }
    const stretch = state === 'stretch';
    if (dockTrip) stopTrip(now);
    stateTo(stretch ? 'stretch' : 'dash', now, stretch ? 420 : 1000);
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
