// Tilcayo 1.0 — a touch-transparent Home Screen overlay. It never changes scenes or icon frames.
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
  let pager = null, pagerAt = -Infinity, pagerCheckAt = -Infinity, pageMoving = false;
  let layer, keyframeClass, valueClass, nativeMotion = false, pathAt = -Infinity, shadeAt = -Infinity;
  let x = 0, y = 0, dx = 1, dy = 0, turnAt = 0, lane = 0, phase = 0, seed = 0x544c4359;

  let extras = [], extraGrab = null, manualSeat = null, landingIcons = [];

  let obstacles = [], perches = [], route = [], routeI = 0, routeAt = 0, dock = null, dockAt = -Infinity;
  let state = 'walk', stateAt = 0, until = 0, nextMood = 0, jumpAt = -Infinity;
  let air = null, hops = [], anchor = null, parkourScan = null, parkourReport = '';
  let dockLeg = null, dockHome = null, dockAct = 0;
  const recentLandings = [];
  const preparingParkour = () => ['dockIdle','dockWalk','dockPlay','flip','dockReady'].includes(state);
  const dockMoving = () => state === 'dockWalk' || state === 'dockStroll';
  let lastPose = '', touch = null, bedView, zView, sleepBroken = false, sleepPaint = null, sleepAt = -Infinity;
  let grabbed = null, dragTilt = 0, turnLean = 0, dropAt = -Infinity;
  const mix = (a, b, t) => a + (b-a)*t;
  const ease = t => { t = clamp(t, 0, 1); return t*t*(3-2*t); };
  const napping = () => state === 'doze' || state === 'sleep' || state === 'wake';
  const still = () => napping() || state === 'dockIdle' || state === 'dockRest' || state === 'dockWait' || state === 'dockReady' || state === 'flip' || state === 'perch' || state === 'dockPlay' || state === 'stretch' || state === 'grab' || state === 'seated';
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
      moods: flag('moods'), dock: flag('dock'), count: Math.round(option('count', 1, 1, 10)), tap: flag('tap'), drag: flag('drag'), corner: flag('corner') };
    if (config && Object.keys(next).every(key => config[key] === next[key])) return false;
    if (!config || mode !== config.mode) {
      dx = x < ((points ? points[0] + points[1] : 0) / 2) ? 1 : -1;
      dy = mode === 'DVD' ? 0.72 : 0;
      lane = 0; turnAt = 0; jumpAt = -Infinity; clearIcons(); nextMood = 0;
    }
    if (!config || next.shade !== config.shade) clearIcons();
    if (!next.moods && (state === 'stretch' || state === 'dash')) stateTo('walk', Date.now(), 0);
    if (!config || next.dock !== config.dock) {
      clearIcons(); dockAt = -Infinity; jumpAt = -Infinity;
      if (!grabbed && !manualSeat) resetDock(Date.now(), next.dock);
      if (config) {
        for (const e of extras) if (e !== extraGrab && !e.seat && e.p) {
          e.p=extraPoint(e,Date.now()); e.motion=null; e.wait=0; stopExtraPath(e); e.view.setCenter_(e.p);
          if (next.dock) e.p=null;
        }
      }
    }
    config = next;
    if (grabbed && !next.drag) releaseGrab(Date.now(), true);
    if (extraGrab && !next.drag) { releaseExtra(Date.now(),true); touch=null; }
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
    landingIcons = [];
    for (const entry of new Set([...entries, ...(scan ? scan.fresh : [])])) if (entry.shade) entry.shade.removeFromSuperview();
    entries = [];
    scan = null;
    iconScanned = null;
    obstacles = []; perches = [];
    resetRoute();
  }
  let starMenu = null, starFrame = null, starPress = false;
  function closeStar() {
    if (starMenu) starMenu.removeFromSuperview();
    starMenu = starFrame = null; starPress = false;
  }
  function hide() {
    closeStar();
    if (animation) { animation(); animation = null; }
    if (overlay) overlay.setHidden_(true);
    if (nativeMotion) layer.removeAnimationForKey_(PATH_KEY);
    pathAt = shadeAt = -Infinity;
    if (entries.length || scan || perches.length || landingIcons.length) clearIcons();
    if (bedView) hideSleep();
    const now=Date.now(); leaveSeat(now); resetExtras(now);
    if (grabbed) resetDock(now,config.dock);
    touch = grabbed = null; dragTilt = turnLean = 0; dropAt = -Infinity; dockAt = -Infinity;
    pager = null; pagerAt = pagerCheckAt = -Infinity; pageMoving = false;
    if (config && config.dock) resetDock(Date.now(), true);
  }
  function locatePager(root, controller) {
    const c=cls('SBIconController');
    const ic=(has(c,'sharedInstanceIfExists') && c.sharedInstanceIfExists()) || (has(c,'sharedInstance') && c.sharedInstance());
    const belongs=v=>{
      for (let depth=0; v && depth<32; depth++, v=has(v,'superview') && v.superview()) if (same(v,root)) return true;
      return false;
    };
    for (const x of [controller,has(controller,'iconManager') && controller.iconManager(),ic,has(ic,'iconManager') && ic.iconManager()]) {
      const folder=has(x,'rootFolderController') && x.rootFolderController();
      const v=has(folder,'rootFolderView') && folder.rootFolderView();
      if (v && belongs(v)) return v;
    }
    if (typeof views==='function' && cls('SBRootFolderView')) {
      const list=views('SBRootFolderView');
      if (Array.isArray(list)) return list.slice(0,10).find(belongs) || null;
      if (has(list,'count') && has(list,'objectAtIndex:')) {
        for (let i=0,n=Math.min(10,Number(list.count()));i<n;i++) { const v=list.objectAtIndex_(i); if (belongs(v)) return v; }
      }
    }
    return null;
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
    if (!root || root.isHidden() || !root.window()) return null;
    const now=Date.now();
    if (!same(root,host) || now-pagerAt >= 1400) {
      pagerAt=now;
      try { pager=locatePager(root,controller); } catch (_) { pager=null; }
    }
    return root;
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
  function visible(view) {
    for (let v = view, depth = 0; v && depth < 24; depth++) {
      if ((has(v, 'isHidden') && v.isHidden()) || (has(v, 'alpha') && Number(v.alpha()) <= .01)) return false;
      v = has(v, 'superview') ? v.superview() : null;
    }
    return true;
  }
  function dockPosition(now) {
    if (now - dockAt < (dock ? 850 : 260)) return dock;
    dockAt = now; dock = null;
    try {
      for (const type of ['SBDockView', 'SBFloatingDockView']) {
        let candidates;
        try { candidates = views(type); } catch (_) { continue; }
        for (const v of candidates || []) {
          if (!v || !same(v.window(), host.window()) || !visible(v)) continue;
          const b = overlay.call('convertRect:fromView:', v.bounds(), v);
          if (!rect(b) || b[1] < area[1] + area[3] * .5 || b[1] >= area[1] + area[3] || b[2] < 48) continue;
          const mid = clamp(b[0]+b[2]/2, points[0], points[1]);
          const inset = Math.min(b[2]*.45, size*.46 + 5);
          const left = Math.min(mid, Math.max(b[0]+inset, points[0]));
          const right = Math.max(mid, Math.min(b[0]+b[2]-inset, points[1]));
          const floor = b[1] + Math.min(26, b[3]*.30);
          dock = { left, right, y: clamp(floor-size*.43, points[2], points[3]), top: b[1], view: v };
          return dock;
        }
      }
    } catch (_) {}
    return null;
  }
  function stateTo(value, now, duration) {
    state = value; stateAt = now; until = now + duration; pathAt = -Infinity; resetRoute();
  }
  function resetDock(now, useDock) {
    air = anchor = null; dockLeg = dockHome = null; hops = []; parkourScan = null;
    stateTo(useDock ? 'dockWait' : 'walk', now, 0);
  }
  function dockSpot() { return [(dock.left+dock.right)/2, dock.y]; }
  function dockSit(now, afterRun = false, keepSpot = afterRun) {
    air = anchor = null; hops = [];
    if (!keepSpot) [x,y] = dockSpot();
    else { x = clamp(x,dock.left,dock.right); y = dock.y; }
    if (nativeMotion) layer.removeAnimationForKey_(PATH_KEY);
    cat.setCenter_([x,y]);
    stateTo(afterRun ? 'dockRest' : 'dockIdle', now, afterRun ? 180 : 160);
  }
  function dockWalk(now, back) {
    const width = dock.right-dock.left;
    const left = dock.left+width*.12, right = dock.right-width*.12;
    const to = x < (left+right)/2 ? right : left;
    if (Math.abs(to-x)<10) { stateTo(back ? 'doze' : 'dockPlay',now,back ? 820 : 340); return; }
    dockLeg = {from:clamp(x,dock.left,dock.right),to}; dx = Math.sign(to-x);
    stateTo(back ? 'dockStroll' : 'dockWalk',now,clamp(130+Math.abs(to-x)/(95+config.speed*.25)*1000,350,1150));
  }
  const gap = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
  function ledges() {
    return perches.filter(r => r[1]+r[3]*.55 < dock.top)
      .map(r => [clamp(r[0]+r[2]*.5,points[0],points[1]), Math.max(points[2],r[1]-size*.465)])
      .filter(p => p[1]<dock.y-12);
  }
  function landingKey(p) { return p.map(v=>Math.round(v/10)).join('/'); }
  function rememberLanding(p) {
    recentLandings.push(landingKey(p));
    if (recentLandings.length > 22) recentLandings.shift();
  }
  function makeHops() {
    const land = dockHome || dockSpot(), pool = ledges();
    const span = clamp(Math.max((points[1]-points[0])*.92,(points[3]-points[2])*.50),210,440);
    const visited = new Map();
    recentLandings.forEach((key,i)=>visited.set(key,(visited.get(key)||0)+1+i/recentLandings.length));
    const path = [];
    const wanted = Math.min(pool.length,4+Math.floor(random()*3));
    let from = [x,y];
    while (path.length < wanted) {
      let best = null, value = -Infinity;
      for (const p of pool) {
        const d = gap(p,from);
        if (d<22 || (path.length && d>span) || path.some(other=>gap(other,p)<16)) continue;
        const score = -(visited.get(landingKey(p))||0)*4 - d*.006 + random()*2.5 + (p[1]<from[1]? .28 : 0);
        if (score>value) { value=score; best=p; }
      }
      if (!best) break;
      path.push(best); from=best;
    }
    return path.length ? [...path,land] : [];
  }
  function startHop(now) {
    const to = hops.shift(), from = [x,y], distance = gap(to,from);
    const duration = clamp(260+distance/(240+config.speed*.58)*1000,390,distance>340 ? 1450 : 1000);
    const style = !hops.length ? 2 : Math.floor(random()*3);
    air = { from, to, height: clamp(size*(style===1?.57:.36)+distance*.10,24,102), home: !hops.length, style };
    if (Math.abs(to[0]-x)>2) dx = Math.sign(to[0]-x);
    stateTo('jump',now,duration);
  }
  function launchParkour(now) {
    const width = dock.right-dock.left;
    dockHome = [x<(dock.left+dock.right)/2 ? dock.right-width*.16 : dock.left+width*.16,dock.y];
    hops = makeHops();
    if (!hops.length) return false;
    const report = 'jumping via ' + (hops.length-1) + ' landing(s)';
    if (report !== parkourReport) { parkourReport = report; log('Tilcayo: Dock parkour',report); }
    startHop(now); return true;
  }
  function dockMood(now) {
    if (!dockPosition(now)) {
      if (state !== 'dockWait') resetDock(now,true);
      return;
    }
    if (state === 'dockWait') { dx = face || 1; dy = 0; dockSit(now); return; }
    if (dockHome) { dockHome = [clamp(dockHome[0],dock.left,dock.right),dock.y]; }
    const land = dockHome || dockSpot();
    if (state === 'jump' || state === 'perch') {
      if (!scan) {
        const active = ledges();
        const targets = [anchor, air && !air.home ? air.to : null, ...hops.slice(0,-1)].filter(Boolean);
        if (targets.some(t=>!active.some(p=>gap(p,t)<=10))) { dockSit(now,true); return; }
      }
      if (hops.length) hops[hops.length-1] = land;
      if (air && air.home) air.to = land;
    } else { x = clamp(x,dock.left,dock.right); y = dock.y; }
    if (state === 'dockReady' && parkourScan !== perches && !scan) {
      parkourScan = perches;
      if (launchParkour(now)) return;
    }
    if (now < until) return;
    switch (state) {
      case 'dockIdle': dockWalk(now,false); break;
      case 'dockWalk': x = clamp(dockLeg.to,dock.left,dock.right); stateTo('dockPlay',now,365); break;
      case 'dockPlay': dockAct = (dockAct+1)%3; stateTo('flip',now,625); break;
      case 'dockStroll': x = clamp(dockLeg.to,dock.left,dock.right); stateTo('doze',now,820); break;
      case 'flip':
        if (scan || !launchParkour(now)) {
          parkourScan = perches;
          if (!scan) iconScanned = null;
          stateTo('dockReady',now,1500);
        }
        break;
      case 'dockReady':
        if (parkourReport !== 'no landings') {
          parkourReport = 'no landings'; log('Tilcayo: Dock parkour waiting for visible icons');
        }
        stateTo('doze',now,820); break;
      case 'jump': {
        const landing = air;
        [x,y] = landing.to; air = null;
        if (landing.home) dockSit(now,true);
        else { anchor = landing.to; rememberLanding(anchor); stateTo('perch',now,105+random()*125); }
        break;
      }
      case 'perch': startHop(now); break;
      case 'dockRest': dockWalk(now,true); break;
      case 'doze': stateTo('sleep',now,4200+random()*5000); break;
      case 'sleep': stateTo('wake',now,880); break;
      case 'wake': dockSit(now,false,true); break;
    }
  }
  function mood(now) {
    if (grabbed || manualSeat) return;
    if (config.dock) { dockMood(now); return; }
    if (state !== 'walk' && now >= until) {
      const dash = state === 'stretch' && until-stateAt === 420;
      stateTo(dash ? 'dash' : 'walk', now, dash ? 1050 : 0);
      nextMood = now + 5800 + random()*4000;
      return;
    }
    if (state !== 'walk') return;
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
    if (config.dock || config.mode !== 'Aisles' || (state !== 'walk' && state !== 'dash')) return;
    if (route.length && routeI < route.length) return;
    if (now < routeAt) return;
    if (iconScanned !== null && !scan) route = planPath([x,y], null, points, obstacles, clamp(size*.22,5,20));
    routeI = 0; routeAt = now + 450;
    pathAt = -Infinity;
  }
  function follow(distance) {
    while (distance > 0.01 && routeI < route.length) {
      const target = route[routeI], mx = target[0] - x, my = target[1] - y, gap = Math.hypot(mx, my);
      if (gap > .01) { dx = mx/gap; dy = my/gap; }
      if (gap <= distance) { x = target[0]; y = target[1]; distance -= gap; routeI++; }
      else { x += dx*distance; y += dy*distance; return 0; }
    }
    return distance;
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
      const t = jumpTravel(now), u = ease(t);
      x = mix(air.from[0],air.to[0],u); y = mix(air.from[1],air.to[1],u); return;
    }
    if (dockMoving() && dock && dockLeg) { x = mix(dockLeg.from,dockLeg.to,ease(jumpPhase(now))); y = dock.y; return; }
    if (config.dock || still()) return;
    let distance = dt * config.speed * (state === 'dash' ? 1.75 : 1);
    if (config.mode === 'Aisles') {
      follow(distance); return;
    }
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
  function iconViews(type, limit) {
    try {
      const list = views(type);
      if (Array.isArray(list)) return list.slice(0,limit);
      const count = Number(readIconValue(list,'count'));
      if (Number.isInteger(count) && count>0 && has(list,'objectAtIndex:'))
        return Array.from({length:Math.min(count,limit)},(_,i)=>list.objectAtIndex_(i));
    } catch (_) {}
    return [];
  }
  function dockIconRect(under) {
    try {
      if (!under || !visible(under)) return null;
      const b = under.bounds();
      if (!rect(b)) return null;
      const r = overlay.call('convertRect:fromView:',b,under);
      return rect(r) && r[2]>=20 && r[3]>=20 && r[2]<=128 && r[3]<=128 ? r : null;
    } catch (_) { return null; }
  }
  function cacheIcons(now) {
    const dockMode = config.dock, identify = config.drag || dockMode;
    if (!scan) {
      if (iconScanned !== null && now - iconScanned < (identify ? 1000 : 1600)) return;
      iconScanned = now;
      const icons = iconViews('SBIconView',identify ? 176 : 68);
      const folders = identify ? iconViews('SBFolderIconView',32) : [];
      const list = folders.length ? icons.concat(folders) : icons;
      const base = identify ? dockPosition(now) : null;
      scan = { list, window: host.window(), old: new Map(entries.map(e => [e.id, e])), fresh: [], boxes: [], ledges: [], ledgeIDs: new Set(), landingIDs: new Set(), landings: [], base,
        dockTypes: identify ? ['SBDockView','SBFloatingDockView'].map(optionalClass).filter(Boolean) : [],
        folderType: identify ? optionalClass('SBFolderIcon') : null, folderViewType: identify ? optionalClass('SBFolderIconView') : null,
        appType: identify ? optionalClass('SBApplicationIcon') : null, i: 0 };
    }
    const { list, window, old, fresh, base, dockTypes } = scan;
    const limit = Math.min(list.length,identify ? 208 : 68);
    const end = Math.min(limit,scan.i + (dockMode && preparingParkour() ? 12 : identify ? 8 : 4));
    while (scan.i < end) {
      const icon = list[scan.i++];
      if (!icon || !same(icon.window(), window) || !visible(icon)) continue;
      const model = readIconValue(icon, 'icon');
      const isApp = !!readIconValue(model, 'isApplicationIcon') || (identify && !!(readIconValue(model, 'applicationBundleID') || readIconValue(model, 'applicationBundleIdentifier'))) || kindOf(model,scan.appType);
      const isFolder = identify && !isApp && (readIconValue(model, 'isFolderIcon') || readIconValue(model, 'folder') || readIconValue(icon, 'folderIcon') ||
        kindOf(model, scan.folderType) || kindOf(icon, scan.folderViewType));
      const art = isApp || isFolder;
      const under = (art && (readIconValue(icon, '_iconImageView') || (identify && readIconValue(icon, 'iconImageView')) ||
        (isFolder && (readIconValue(icon, 'folderIconImageView') || readIconValue(icon, '_folderIconImageView'))))) || (config.mode === 'Aisles' && icon);
      if (identify && art) {
        const r = dockIconRect(under) || dockIconRect(icon);
        if (r && r[0]+r[2]*.25 >= area[0] && r[0]+r[2]*.75 <= area[0]+area[2] && r[1]>=area[1] && r[1]<area[1]+area[3]) {
          const key = r.map(v=>Math.round(v/4)).join('/');
          if (!scan.landingIDs.has(key)) { scan.landingIDs.add(key); scan.landings.push({icon,r}); }
          if (dockMode && outsideDock(icon,base,dockTypes) && !scan.ledgeIDs.has(key)) { scan.ledgeIDs.add(key); scan.ledges.push(r); }
        }
      }
      if (!under || (dockMode && (!config.shade || shadeBroken))) continue;
      const id = art && under !== icon ? String(under.hash()) : '';
      if (under !== icon && !visible(under)) continue;
      const b = under.bounds();
      if (!rect(b)) continue;
      const r = overlay.call('convertRect:fromView:', b, under);
      if (!rect(r) || r[0] + r[2] <= 0 || r[1] + r[3] <= 0 || r[0] >= area[2] || r[1] >= area[3]) continue;
      if (config.mode === 'Aisles') scan.boxes.push(r);
      if (!isApp || !config.shade || shadeBroken) continue;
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
    if (scan.i < limit) return;
    const retained = new Set(fresh);
    for (const e of old.values()) if (e.shade && !retained.has(e)) e.shade.removeFromSuperview();
    entries = fresh;
    if (JSON.stringify(obstacles) !== JSON.stringify(scan.boxes)) {
      obstacles = scan.boxes;
      if (state === 'walk' || state === 'dash') { resetRoute(); pathAt = -Infinity; }
    }
    perches = scan.ledges;
    if (identify) iconScanned = now;
    landingIcons = scan.landings; scan = null;
    if (manualSeat && !freshSeat(manualSeat)) leaveSeat(now);
    for (const e of extras) if (e.seat && !freshSeat(e.seat)) {
      e.p=extraPoint(e,now); e.seat=null; e.wait=now; stopExtraPath(e); e.view.setCenter_(e.p);
    }
  }
  function readIconValue(object, selector) {
    try { return has(object, selector) ? object.call(selector) : null; }
    catch (_) { return null; }
  }
  function optionalClass(name) {
    try { return cls(name); } catch (_) { return null; }
  }
  function kindOf(view, type) {
    try { return !!type && has(view,'isKindOfClass:') && !!view.isKindOfClass_(type); } catch (_) { return false; }
  }
  function outsideDock(icon, base, types) {
    for (let view = icon, depth = 0; view && depth < 24; depth++) {
      if ((base && same(view, base.view)) || readIconValue(view, 'isJittering') || types.some(type => kindOf(view,type))) return false;
      if (view === host || !has(view,'superview')) break;
      view = view.superview();
    }
    return true;
  }
  // Icon artwork is only read for coordinates; no snapshots, labels or icon transforms.
  function seatSpot(r) {
    return [clamp(r[0]+r[2]/2,points[0],points[1]),clamp(r[1]-size*.465,points[2],points[3])];
  }
  function findSeat(p) {
    const candidates = scan ? landingIcons.concat(scan.landings) : landingIcons;
    let hit = null, best = Infinity;
    for (const item of candidates) {
      const [l,t,w,h] = item.r, [cx,cy] = seatSpot(item.r);
      if (!visible(item.icon) || p[0]<l-7 || p[0]>l+w+7 || p[1]<cy-Math.max(15,size*.23) || p[1]>t+h*.46) continue;
      const score = Math.abs(p[0]-cx)+Math.abs(p[1]-cy)*.7;
      if (score<best) { hit=item; best=score; }
    }
    return hit;
  }
  function seatAt(seat,now) {
    const t = clamp((now-seat.at)/200,0,1);
    return [mix(seat.from[0],seat.spot[0],ease(t)),mix(seat.from[1],seat.spot[1],ease(t))];
  }
  function freshSeat(seat) {
    const target=landingIcons.find(o=>same(o.icon,seat.icon));
    if (!target) return false;
    seat.spot=seatSpot(target.r); return true;
  }
  function leaveSeat(now) {
    if (!manualSeat) return;
    manualSeat=null;
    resetDock(now,config.dock); nextMood=now+1100;
  }
  function stopExtraPath(e) {
    if (e.layer && e.nativePath) {
      try { e.layer.removeAnimationForKey_(PATH_KEY); } catch (_) {}
      e.nativePath=false;
    }
  }
  function resetExtras(now) {
    for (const e of extras) {
      stopExtraPath(e); e.seat=e.motion=null; e.hidden=true; e.view.setHidden_(true);
      e.wait=now+100+e.id*105;
    }
    if (touch && touch.extra) touch=null;
    extraGrab=null;
  }
  function syncExtras(now) {
    const wanted=config.count-1;
    while (extras.length>wanted) {
      const e=extras.pop(); stopExtraPath(e); e.view.removeFromSuperview();
      if (extraGrab===e) extraGrab=null;
      if (touch && touch.extra===e) touch=null;
    }
    while (extras.length<wanted) {
      const id=extras.length+1, view=cls('UIImageView').alloc().initWithImage_(image('walk-0'));
      view.setUserInteractionEnabled_(false); view.setContentMode_(1); view.setHidden_(true);
      const e={id,view,frame:'walk-0',size:0,hidden:true,step:0,wait:now+id*110,p:null,turn:0,paint:-Infinity};
      try {
        const l=view.layer();
        if (nativeMotion && has(l,'addAnimation:forKey:') && has(l,'removeAnimationForKey:')) e.layer=l;
      } catch (_) {}
      overlay.addSubview_(view); extras.push(e);
    }
    for (const e of extras) if (e.size!==size) {
      e.size=size; e.view.setBounds_([0,0,size,size]); e.motion=null; stopExtraPath(e);
      if (e.p) e.p=[clamp(e.p[0],points[0],points[1]),clamp(e.p[1],points[2],points[3])];
      if (e.seat) { const target=landingIcons.find(o=>same(o.icon,e.seat.icon)); if (target) e.seat.spot=seatSpot(target.r); }
    }
  }
  function extraPoint(e,now) {
    if (e.seat) return seatAt(e.seat,now);
    const m=e.motion;
    if (!m) return e.p;
    const t=clamp((now-m.at)/m.ms,0,1), u=m.hop ? ease(t) : t;
    return [mix(m.from[0],m.to[0],u),Math.max(points[2],mix(m.from[1],m.to[1],u)-(m.hop ? Math.sin(Math.PI*t)*m.hop : 0))];
  }
  function animateExtra(e,now) {
    stopExtraPath(e);
    if (!e.layer || !e.motion && !e.seat) return;
    try {
      const ms=e.seat ? 200 : e.motion.ms;
      const values=Array.from({length:13},(_,i)=>valueClass.valueWithCGPoint_(extraPoint(e,now+ms*i/12)));
      const curve=keyframeClass.animationWithKeyPath_('position');
      curve.setValues_(values); curve.setCalculationMode_('linear'); curve.setDuration_(ms/1000);
      curve.setRemovedOnCompletion_(false); curve.setFillMode_('forwards');
      e.view.setCenter_(extraPoint(e,now+ms)); e.layer.addAnimation_forKey_(curve,PATH_KEY); e.nativePath=true;
    } catch (_) { e.layer=null; e.view.setCenter_(extraPoint(e,now)); }
  }
  function extraDock(e) {
    return [mix(dock.left,dock.right,((e.id*7+e.step*3)%17)/16),dock.y];
  }
  function extraMove(e,now) {
    const from=e.p.slice();
    let to, hop=0, ms;
    e.step++;
    if (config.dock) {
      const choices=ledges().filter(p=>gap(p,from)>24);
      // Alternating Dock walks, two different perches, then a return to the Dock.
      const show=e.step%6;
      if (choices.length && (show===2 || show===3)) {
        to=choices[(e.id*7+e.step*13)%choices.length]; hop=size*.42;
      } else {
        to=extraDock(e); if (Math.abs(from[1]-dock.y)>5) hop=size*.48;
      }
      ms=clamp(gap(from,to)*1000/(100+config.speed*.65)+(hop?250:100),350,1300);
      if (show===5) e.wait=now+ms+900+e.id*60;
    } else {
      const [l,r,t,b]=points;
      const angle=e.id*2.399963+e.step*1.7;
      if (config.mode==='Patrol') {
        const onRight=from[0]>(l+r)/2;
        to=[onRight? l:r,mix(t,b,.22+.56*((e.id+e.step)%10)/9)];
      } else if (config.mode==='Aisles') {
        const goal=[mix(l,r,(1+Math.cos(angle))/2),mix(t,b,(1+Math.sin(angle))/2)];
        to=planPath(from,goal,points,obstacles,Math.min(14,size*.18))[0] || goal;
      } else {
        const stride=clamp(config.speed*.9,36,Math.max(r-l,b-t)*1.4);
        const a=config.mode==='DVD' ? (Math.PI/4+Math.PI/2*((e.id+e.step)%4)) : angle;
        to=[bounce(from[0]+Math.cos(a)*stride,Math.cos(a),l,r)[0],bounce(from[1]+Math.sin(a)*stride,Math.sin(a),t,b)[0]];
      }
      ms=Math.max(120,gap(from,to)*1000/config.speed);
    }
    e.motion={at:now,ms,from,to,hop};
    if (Math.abs(to[0]-from[0])>1) e.face=Math.sign(to[0]-from[0]);
    animateExtra(e,now);
  }
  function drawExtras(now,scrolling) {
    for (const e of extras) {
      const held=e===extraGrab;
      const hideNow=!held && (scrolling || config.dock && !dock);
      if (e.hidden!==hideNow) { e.view.setHidden_(hideNow); e.hidden=hideNow; }
      if (hideNow) continue;
      if (!e.p) {
        e.p=config.dock ? extraDock(e) : [mix(points[0],points[1],((e.id*7)%19)/18),mix(points[2],points[3],.19+((e.id*11)%19)/30)];
        e.view.setCenter_(e.p);
      }
      if (!held && !e.seat) {
        if (e.motion && now>=e.motion.at+e.motion.ms) { e.p=e.motion.to; e.motion=null; }
        if (!e.motion && now>=e.wait) extraMove(e,now);
      }
      if (now-e.paint<32) continue;
      e.paint=now;
      if (!e.nativePath && (held || e.motion || e.seat)) e.view.setCenter_(extraPoint(e,now));
      const m=e.motion, isWalking=!held && m && !m.hop;
      const key=isWalking ? WALK[Math.floor((now-m.at)*config.gait/1000)%WALK.length] : WALK[0];
      if (key!==e.frame) { e.view.setImage_(image(key)); e.frame=key; }
      const t=m && m.hop ? Math.sin(Math.PI*clamp((now-m.at)/m.ms,0,1)) : 0;
      const tilt=held ? e.turn*Math.exp(-Math.max(0,now-e.at-75)/100) : 0;
      const sx=held ? .91 : 1+t*.16, sy=held ? 1.14 : 1-t*.11;
      const dir=e.face||1, a=Math.cos(tilt), b=Math.sin(tilt);
      const poseKey=[dir,Math.round(t*40),Math.round(tilt*100),held].join('/');
      if (poseKey!==e.poseKey) { e.poseKey=poseKey; e.view.setTransform_([dir*sx*a,dir*sx*b,-sy*b,sy*a,0,0]); }
    }
  }
  function carryExtra(e,p,now) {
    e.turn=clamp((p[0]-e.last[0])/clamp(now-e.at,9,80)*1.35,-.54,.54);
    e.last=p.slice(); e.at=now;
    e.p=[clamp(p[0]+e.offset[0],points[0],points[1]),clamp(p[1]+e.offset[1],points[2],points[3])];
    e.view.setCenter_(e.p);
  }
  function releaseExtra(now,cancelled) {
    if (!extraGrab) return;
    const e=extraGrab; extraGrab=null;
    const pick=!cancelled && !suspendPageEffects(now) && findSeat(e.raw || e.p);
    if (pick) { e.seat={icon:pick.icon,from:e.p.slice(),spot:seatSpot(pick.r),at:now}; animateExtra(e,now); }
    else { e.wait=now; if (config.dock && dock) { e.step=3; extraMove(e,now); } }
    e.raw=null;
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
      const zAlpha = ease((f-.24)/.76) * Math.sin(cycle*Math.PI)**1.35;
      const breath = (.5-.5*Math.cos(now/440))*.038*f;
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
        const drift = Math.sin(cycle*Math.PI)*size*.11*direction;
        zView.setCenter_([clamp(x+size*.06+direction*size*.26+drift, area[0]+side*.5, area[0]+area[2]-side*.5), Math.max(area[1]+side*.5,y-size*.47-ease(cycle)*size*.25)]);
        zView.setAlpha_(zAlpha);
      }
      sleepPaint = { x,y,size,base,zz };
    } catch (error) { sleepBroken = true; try { hideSleep(); } catch (_) {} log('Tilcayo: sleep art unavailable:', String(error)); }
  }
  function jumpPhase(now) { return clamp((now-stateAt)/Math.max(1,until-stateAt),0,1); }
  function jumpTravel(now) { return clamp((jumpPhase(now)-.15)/.70,0,1); }
  function center(now) {
    if (manualSeat) return seatAt(manualSeat,now);
    if (state === 'jump' && air) {
      const t = jumpTravel(now);
      const arc = Math.sin(Math.PI*t)**(air.style===1?.72:1.22)*air.height;
      return [x, Math.max(points[2],y-arc)];
    }
    if (state === 'flip') {
      const t = clamp((jumpPhase(now)-.13)/.74,0,1);
      return [x, Math.max(points[2],y-4*t*(1-t)*clamp(size*.70,32,91))];
    }
    const bob = still() ? 0 : (.5-.5*Math.cos(phase*Math.PI)) * 2.8 * size / SIDE;
    const j = clamp((now - jumpAt) / 380, 0, 1);
    const hop = 4*j*(1-j)*Math.min(21,size*.27);
    return [x, Math.max(points[2], y - bob - hop)];
  }
  function advance(dt, time, predict = false) {
    const ox = x, oy = y;
    move(dt, time, predict);
    if (state !== 'jump' && (x !== ox || y !== oy)) phase = (phase + dt * config.gait * (state === 'dash' ? 1.45 : 1)) % WALK.length;
  }
  function pose(now, direction) {
    let sx = 1, sy = 1, lift = 0, tilt = 0;
    if (grabbed) {
      const hang = ease((now-grabbed.start)/165);
      sx -= .09*hang; sy += .17*hang;
    } else if (napping()) {
      const q = sleepBlend(now);
      sx += .19*q; sy -= .38*q; lift += size*.16*q; tilt += .09*direction*q;
      if (state === 'wake') { const stretch = Math.sin(Math.PI*jumpPhase(now)); sx += .23*stretch; sy -= .09*stretch; }
    } else if (state === 'stretch') {
      const q = Math.sin(Math.PI*ease(jumpPhase(now)));
      sx += .22*q; sy -= .23*q; lift = size*.095*q; tilt = -.12*direction*q;
    } else if (state === 'dockPlay') {
      const q = Math.sin(jumpPhase(now)*Math.PI);
      const wiggle = Math.sin(jumpPhase(now)*Math.PI*4);
      sx += (dockAct===0 ? .25 : -.10)*q; sy += (dockAct===1 ? .23 : -.14)*q;
      tilt = direction*(dockAct===2 ? .27*wiggle : .15*q); lift = -size*.07*q;
    } else if (state === 'flip') {
      const p = jumpPhase(now), t = clamp((p-.13)/.74,0,1);
      const squash = .25*Math.sin(Math.PI*clamp(p/.19,0,1)) + .31*Math.sin(Math.PI*clamp((p-.83)/.17,0,1));
      const tuck = Math.sin(Math.PI*t);
      sx += squash*.92-tuck*.14; sy -= squash+tuck*.19;
      lift = size*squash*.43; tilt = direction*2*Math.PI*ease(t);
    } else if (state === 'jump') {
      const p = jumpPhase(now), t = jumpTravel(now), flight = Math.sin(Math.PI*t);
      const crouch = Math.sin(Math.PI*clamp(p/.17,0,1));
      const impact = Math.sin(Math.PI*clamp((p-.83)/.15,0,1));
      const squash = .27*crouch + .33*impact;
      const recoil = .08*Math.sin(Math.PI*clamp((p-.91)/.09,0,1));
      const style = air ? air.style : 0;
      sx += squash-recoil+flight*(style===1?-.13:.31);
      sy += recoil-squash+flight*(style===1?.32:-.14);
      tilt = direction*(style===2 ? .44 : .54)*flight*(t*2-1);
      lift = size*(squash*.44-.035*flight);
    } else if (!still()) {
      const stride = Math.cos(phase*Math.PI);
      sx += .045*stride; sy -= .055*stride;
      tilt += turnLean + direction*.035*Math.sin(phase*Math.PI);
    }
    const landing = (now-dropAt)/270;
    if (landing>=0 && landing<1 && !grabbed && state !== 'jump') {
      const rebound = Math.sin(landing*Math.PI*2)*(1-landing)**2;
      sx += .31*rebound; sy -= .32*rebound; lift += size*.09*rebound;
    }
    tilt += dragTilt;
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
    const saved = [x,y,dx,dy,phase,lane,turnAt,seed,routeI], positions=[center(now)];
    try {
      for (let i=1;i<=PATH_SAMPLES;i++) {
        const at=now+i*PATH_STEP*1000;
        advance(PATH_STEP,at,true); positions.push(center(at));
      }
    } finally { [x,y,dx,dy,phase,lane,turnAt,seed,routeI]=saved; }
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
      curve.setDuration_(PATH_STEP*PATH_SAMPLES);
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
  function suspendPageEffects(now) {
    if (now-pagerCheckAt < 48) return pageMoving;
    pagerCheckAt=now;
    let moving=false;
    if (pager) try {
      moving=has(pager,'isScrolling') && pager.isScrolling();
      const scroll=!moving && has(pager,'scrollView') && pager.scrollView();
      if (scroll) moving=(has(scroll,'isDragging') && scroll.isDragging()) ||
        (has(scroll,'isDecelerating') && scroll.isDecelerating()) ||
        (has(scroll,'isScrollAnimating') && scroll.isScrollAnimating());
    } catch (_) { moving=false; }
    if (moving !== pageMoving) {
      pageMoving=moving;
      if (moving) {
        closeStar();
        if (!grabbed && !extraGrab) touch=null;
        leaveSeat(now);
        for (const e of extras) if (e.seat) {
          e.p=extraPoint(e,now); e.seat=null; e.wait=now; stopExtraPath(e); e.view.setCenter_(e.p);
        }
        shadeWork(clearIcons);
      }
      else {
        shadeAt = -Infinity;
        if (config.dock && !grabbed && !extraGrab) { resetDock(now,true); dockAt = -Infinity; pathAt = -Infinity; }
      }
    }
    return pageMoving;
  }
  function step(now) {
    if (!points || !enabled || inApp) return;
    const scrolling = suspendPageEffects(now);
    if (scrolling && config.dock && !grabbed && !extraGrab) {
      previous=now;
      return;
    }
    // A slow bridge call does not change walking speed; subdivide to keep turns stable.
    const dt = clamp((now - previous) / 1000, 0, PATH_STEP*PATH_SAMPLES);
    previous = now;
    const leanDt = Math.max(0,Math.min(.12,dt));
    const tiltGoal = grabbed && now-grabbed.at < 100 ? grabbed.tilt : 0;
    dragTilt = mix(dragTilt,tiltGoal,1-Math.exp(-leanDt*(grabbed ? 21 : 13)));
    const oldDx = dx;
    mood(now);
    const dockHidden = config.dock && state === 'dockWait';
    if (overlay.isHidden() !== dockHidden) overlay.setHidden_(dockHidden);
    if (dockHidden) {
      if (sleepPaint) hideSleep();
      if (nativeMotion && Number.isFinite(pathAt)) layer.removeAnimationForKey_(PATH_KEY);
      pathAt = -Infinity; return;
    }
    refreshRoute(now);
    const n = Math.max(1, Math.ceil(dt / PATH_STEP));
    for (let i = 1; i <= n; i++) advance(dt / n, now - dt * 1000 * (1 - i / n));
    if (!still() && state !== 'jump' && dx*oldDx<-.02) turnLean = -Math.sign(dx)*.27;
    turnLean *= Math.exp(-leanDt*10);
    const key = (still() || state === 'jump') ? WALK[0] : WALK[Math.floor(phase)], direction = grabbed ? grabbed.face : Math.abs(dx) < 0.06 ? (face || 1) : dx < 0 ? -1 : 1;
    if (key !== imageName) { cat.setImage_(image(key)); imageName = key; }
    pose(now,direction);
    if (!grabbed && nativeMotion && now-pathAt>=PATH_REFRESH && (!manualSeat || now-manualSeat.at<450)) drawPath(now);
    if (!nativeMotion || grabbed) cat.setCenter_(center(now));
    drawSleep(now,direction);
    drawExtras(now,scrolling);
    if (!scrolling && ((config.shade && !shadeBroken) || config.drag || config.dock || config.mode === 'Aisles') && now-shadeAt>=67) {
      shadeAt = now;
      shadeWork(() => cacheIcons(now));
      if (config.shade && !shadeBroken) shadeWork(() => {
        for (const e of entries) {
          const d = Math.hypot(Math.max(0, Math.abs(x - e.cx) - e.halfW), Math.max(0, Math.abs(y - e.cy) - e.halfH));
          const strength = Math.round(Math.max(0, 1 - d / config.radius) ** 1.55 * 15) / 20;
          if (e.opacity !== strength) changeCorners(e, strength);
        }
      });
    }
  }
  function shadeWork(fn) {
    try { fn(); }
    catch (error) {
      if (!shadeBroken) log('Tilcayo: icon effects unavailable:', String(error));
      shadeBroken = true; try { clearIcons(); } catch (_) {}
    }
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
    if (size !== side) { size = side; if (config.dock) clearIcons(); cat.setBounds_([0, 0, size, size]); }
    const safe = root.safeAreaInsets();
    const pad = config.mode !== 'DVD' && Array.isArray(safe) && safe.length === 4 && safe.every(Number.isFinite) ? safe : [0, 0, 0, 0];
    const next = [...range(bounds[0] + pad[1], bounds[0] + bounds[2] - pad[3], size / 2),
      ...range(bounds[1] + pad[0], bounds[1] + bounds[3] - pad[2], size / 2)];
    const layout = !points || next.some((value, i) => value !== points[i]);
    points = next;
    if (layout || reattach) {
      if (grabbed) releaseGrab(Date.now(),true);
      touch = null;
      if (config.dock) resetDock(Date.now(),true);
      leaveSeat(Date.now()); resetExtras(Date.now());
      resetRoute(); dockAt = -Infinity;
    }
    if (!started) { started = true; x = points[0]; y = points[2] + (points[3] - points[2]) * 0.33; }
    x = clamp(x, points[0], points[1]); y = clamp(y, points[2], points[3]);
    if (!animation || changed || layout || reattach) {
      const now = Date.now();
      syncExtras(now);
      previous = now;
      pathAt = -Infinity;
      shadeAt = !animation ? now : -Infinity;
      cat.setCenter_(center(now));
      if (!config.dock) overlay.setHidden_(false);
      step(now);
    }
    if (!animation) animation = every(TICK, () => guarded(() => step(Date.now())));
    if (!ready) { ready = true; log('Tilcayo 1.0: Home Screen overlay ready', nativeMotion ? '(Core Animation)' : '(timer fallback)'); }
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
    if (manualSeat) return;
    if (napping()) {
      if (state !== 'wake') {
        const target = 1-sleepBlend(now);
        let lo=0, hi=1;
        for (let i=0;i<12;i++) { const m=(lo+hi)/2; if (ease(m)<target) lo=m; else hi=m; }
        stateTo('wake',now,880);
        stateAt=now-(lo+hi)*440; until=stateAt+880;
      }
      return;
    }
    if (config.dock) {
      if (state === 'dockIdle' || state === 'dockRest') stateTo('flip',now,620);
      else if (state === 'perch') until = now;
      return;
    }
    const stretch = state === 'stretch';
    stateTo(stretch ? 'stretch' : 'dash', now, stretch ? 420 : 1000);
    jumpAt = now;
  }
  function shownPosition(now) {
    if (manualSeat) return seatAt(manualSeat,now);
    if (nativeMotion && Number.isFinite(pathAt)) {
      try {
        const shown = layer.presentationLayer(), pos = shown && shown.position();
        if (Array.isArray(pos) && pos.length === 2 && pos.every(Number.isFinite)) return pos;
      } catch (_) {}
    }
    return center(now);
  }
  function carry(p, now) {
    const g = grabbed;
    const vx = (p[0]-g.last[0])*1000/clamp(now-g.at,9,80);
    g.tilt = clamp(vx*.00135,-.54,.54);
    g.last = p.slice(); g.at = now;
    g.raw=[p[0]+g.offset[0],p[1]+g.offset[1]];
    x = clamp(g.raw[0],points[0],points[1]);
    y = clamp(g.raw[1],points[2],points[3]);
    cat.setCenter_([x,y]);
  }
  function releaseGrab(now, cancelled) {
    const g = grabbed;
    grabbed = null;
    if (!g) return;
    touch = null; dropAt = cancelled ? -Infinity : now;
    if (cancelled) dragTilt = 0;
    pathAt = -Infinity; previous = now;
    const pick=!cancelled && !suspendPageEffects(now) && findSeat(g.raw || [x,y]);
    if (pick) {
      manualSeat={icon:pick.icon,from:[x,y],spot:seatSpot(pick.r),at:now};
      [x,y]=manualSeat.spot; stateTo('seated',now,0); return;
    }
    if (config.dock && dockPosition(now)) {
      const landing = [clamp(x,dock.left,dock.right),dock.y];
      if (gap([x,y],landing)<8) dockSit(now,true);
      else { dockHome = landing; hops = [landing]; startHop(now); }
    } else if (config.dock) resetDock(now,true);
    else {
      dx = Math.abs(g.tilt)>.035 ? Math.sign(g.tilt) : g.face;
      stateTo('walk',now,0); nextMood = now+3800;
    }
  }
  function lookAtTouch(window, event) {
    if (!enabled || !animation || !host || !same(window,host.window()) || !event || event.type() !== 0) return;
    if (overlay.isHidden()) return;
    const now = Date.now(), all = event.allTouches();
    if (!all || all.count() !== 1) { starPress=false; releaseGrab(now,true); releaseExtra(now,true); touch = null; return; }
    const finger = all.anyObject(), eventPhase = finger.phase();
    if (eventPhase === 4) { const consume=starPress; starPress=false; releaseGrab(now,true); releaseExtra(now,true); touch = null; return consume; }
    if (eventPhase !== 0 && eventPhase !== 1 && eventPhase !== 3) return;
    const p = finger.locationInView_(overlay);
    if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite)) return;
    if (starFrame) {
      const [left,top,w,h]=starFrame;
      const inside = p[0]>=left && p[0]<=left+w && p[1]>=top && p[1]<=top+h;
      if (eventPhase===0) { if (inside) { starPress=true; return true; } closeStar(); }
      else if (starPress) { if (eventPhase===3) { closeStar(); if (inside) openRepo(); } return true; }
    }
    if (eventPhase === 0) {
      if (grabbed) releaseGrab(now,true);
      if (extraGrab) releaseExtra(now,true);
      const pos=shownPosition(now), asleep=napping();
      const hit=(q,f=.46)=>Math.hypot((p[0]-q[0])/(size*f),(p[1]-q[1]-size*.08)/(size*.45))<=1;
      let closest=hit(pos,asleep?.53:.46) ? gap(p,pos) : Infinity, target=null;
      for (const e of extras) {
        const q=!e.hidden && extraPoint(e,now);
        if (q && hit(q) && gap(p,q)<=closest) { closest=gap(p,q); target=e; }
      }
      touch=Number.isFinite(closest) ? {p:p.slice(),at:now,moved:false,extra:target} : null;
      if (touch) {
        const candidate=touch;
        after(.28,()=>guarded(()=> {
          if (touch!==candidate || candidate.moved || !enabled || !animation || overlay.isHidden() || pageMoving) return;
          if (showStar(candidate.p)) candidate.held=true;
        }));
      }
    } else if (eventPhase === 1 && touch) {
      if (touch.held) return;
      if (gap(p,touch.p)>7) touch.moved = true;
      if (touch.extra) {
        const e=touch.extra;
        if (!extraGrab && touch.moved && config.drag) {
          const at=extraPoint(e,now);
          extraGrab=e; stopExtraPath(e); e.motion=e.seat=null; e.p=at;
          e.offset=[at[0]-touch.p[0],at[1]-touch.p[1]]; e.last=touch.p; e.at=touch.at;
        }
        if (extraGrab) { e.raw=[p[0]+e.offset[0],p[1]+e.offset[1]]; carryExtra(e,p,now); }
        return;
      }
      if (!grabbed && touch.moved && config.drag) {
        const pos = shownPosition(now);
        grabbed = {offset:[pos[0]-touch.p[0],pos[1]-touch.p[1]],face:face||1,start:now,last:touch.p,at:touch.at,tilt:0};
        if (nativeMotion) layer.removeAnimationForKey_(PATH_KEY);
        x = pos[0]; y = pos[1]; air = anchor = dockLeg = null; hops = [];
        jumpAt = -Infinity; manualSeat = null;
        if (sleepPaint) hideSleep();
        stateTo('grab',now,0);
      }
      if (grabbed) carry(p,now);
    } else if (eventPhase === 3) {
      if (touch && touch.held) { touch=null; return; }
      if (extraGrab) {
        const e=extraGrab;
        if (gap(p,e.last)>.1) { e.raw=[p[0]+e.offset[0],p[1]+e.offset[1]]; carryExtra(e,p,now); }
        releaseExtra(now,false);
      } else if (grabbed) {
        if (gap(p,grabbed.last)>.1) carry(p,now);
        releaseGrab(now,false);
      } else if (config.tap && touch && !touch.extra && !touch.moved && gap(p,touch.p)<=7 && now-touch.at<=400) react(now);
      touch = null;
    }
  }
  try {
    hook('UIWindow', 'sendEvent:', (window, orig, event) => {
      try { if (lookAtTouch(window,event)) return; } catch (_) { try { releaseGrab(Date.now(),true); releaseExtra(Date.now(),true); } catch (_) {} touch = null; }
      return orig();
    });
  } catch (error) { log('Tilcayo: touch unavailable:', String(error)); }
  const repoURL = 'https://github.com/VityaIG1/VityaRepo';
  function showStar(p) {
    const labels=cls('UILabel'), colors=cls('UIColor'), fonts=cls('UIFont');
    if (!labels || !colors || !area || area[2]<60 || area[3]<65) return false;
    closeStar();
    const w=Math.min(174,area[2]-16), h=44;
    const left=clamp(p[0]-w/2,area[0]+8,area[0]+area[2]-w-8);
    const top=clamp(p[1]>area[1]+h+62 ? p[1]-h-34 : p[1]+34,area[1]+8,area[1]+area[3]-h-8);
    const frame=[left,top,w,h], label=labels.alloc().initWithFrame_(frame);
    label.setText_('Star on GitHub'); label.setTextAlignment_(1);
    label.setTextColor_(colors.whiteColor());
    label.setBackgroundColor_(colors.colorWithRed_green_blue_alpha_(.13,.13,.16,.97));
    if (has(fonts,'boldSystemFontOfSize:')) label.setFont_(fonts.boldSystemFontOfSize_(15));
    label.layer().setCornerRadius_(12); label.setClipsToBounds_(true);
    overlay.addSubview_(label); starMenu=label; starFrame=frame;
    return true;
  }
  function openRepo() {
    const workspace = cls('LSApplicationWorkspace');
    const ws = has(workspace,'defaultWorkspace') && workspace.defaultWorkspace();
    const urls = cls('NSURL');
    const url = has(urls,'URLWithString:') && urls.URLWithString_(repoURL);
    if (!url) return;
    if (has(ws,'openURL:') && ws.openURL_(url)) return;
    const sb = cls('UIApplication').sharedApplication();
    if (has(sb,'applicationOpenURL:')) sb.applicationOpenURL_(url);
  }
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
