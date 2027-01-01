// Tilcayo 1.1 — a non-interactive Home Screen overlay. It never changes scenes or icon frames.
(() => {
  const ART = /* TILCAYO_ASSETS */ {};
  const SIDE = 64, TICK = 0.02, SHADE_TAG = 0x544c4359;
  const PATH_KEY = 'Tilcayo.position', PATH_STEP = 0.06, PATH_SAMPLES = 7, PATH_REFRESH = 140;
  const WALK = ['walk-0', 'walk-1', 'walk-0', 'walk-2'];
  const MODES = ['Patrol', 'DVD', 'Wander'];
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
    const mode = MODES.find(m => m.toLowerCase() === raw) || (/^[0-2]$/.test(raw) ? MODES[Number(raw)] : 'Patrol');
    const next = { mode, speed: option('speed', 80, 20, 800), gait: option('gait', 8, 2, 24),
      scale: option('scale', 100, 30, 350), shade: !/^(false|0|no|off)$/i.test(textPref('shade')),
      radius: option('radius', 100, 45, 240) };
    if (config && Object.keys(next).every(key => config[key] === next[key])) return false;
    if (!config || mode !== config.mode) {
      dx = x < ((points ? points[0] + points[1] : 0) / 2) ? 1 : -1;
      dy = mode === 'DVD' ? 0.72 : 0;
      lane = 0; turnAt = 0;
    }
    if (!next.shade || !config || next.shade !== config.shade) clearIcons();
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
  }
  function hide() {
    if (animation) { animation(); animation = null; }
    if (overlay) overlay.setHidden_(true);
    if (nativeMotion) layer.removeAnimationForKey_(PATH_KEY);
    pathAt = shadeAt = -Infinity;
    if (entries.length || scan) clearIcons();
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
  function move(dt, now) {
    const [left, right, top, bottom] = points;
    const distance = dt * config.speed;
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
      scan = { list, window: host.window(), old: new Map(entries.map(e => [e.id, e])), fresh: [], i: 0 };
    }
    const { list, window, old, fresh } = scan;
    const end = Math.min(list.length, scan.i + 4);
    while (scan.i < end && fresh.length < 52) {
      const icon = list[scan.i++];
      if (!icon || icon.isHidden() || !same(icon.window(), window) || !has(icon, '_iconImageView')) continue;
      const model = has(icon, 'icon') && icon.icon();
      if (!has(model, 'isApplicationIcon') || !model.isApplicationIcon()) continue;
      const under = icon._iconImageView();
      if (!under || under.isHidden()) continue;
      const b = under.bounds();
      if (!rect(b)) continue;
      const r = overlay.call('convertRect:fromView:', b, under);
      if (!rect(r) || r[0] + r[2] <= 0 || r[1] + r[3] <= 0 || r[0] >= area[2] || r[1] >= area[3]) continue;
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
    if (scan.i < list.length && fresh.length < 52) return;
    const retained = new Set(fresh);
    for (const e of old.values()) if (e.shade && !retained.has(e)) e.shade.removeFromSuperview();
    entries = fresh;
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
  function center() {
    const bob = Math.abs(Math.sin(phase * Math.PI / 2)) * 2.5 * size / SIDE;
    return [x, Math.max(points[2], y - bob)];
  }
  function advance(dt, time) {
    move(dt, time);
    phase = (phase + dt * config.gait) % WALK.length;
  }
  // Core Animation interpolates positions at display refresh, independently of the JinSB timer.
  function drawPath(now) {
    const saved = [x, y, dx, dy, phase, lane, turnAt, seed];
    const positions = [center()];
    try {
      for (let i = 1; i <= PATH_SAMPLES; i++) {
        advance(PATH_STEP, now + i * PATH_STEP * 1000);
        positions.push(center());
      }
    } finally { [x, y, dx, dy, phase, lane, turnAt, seed] = saved; }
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
    const n = Math.max(1, Math.ceil(dt / PATH_STEP));
    for (let i = 1; i <= n; i++) advance(dt / n, now - dt * 1000 * (1 - i / n));
    const key = WALK[Math.floor(phase)], direction = Math.abs(dx) < 0.06 ? (face || 1) : dx < 0 ? -1 : 1;
    if (key !== imageName) { cat.setImage_(image(key)); imageName = key; }
    if (face !== direction) { cat.setTransform_([direction, 0, 0, 1, 0, 0]); face = direction; }
    if (nativeMotion && now - pathAt >= PATH_REFRESH) drawPath(now);
    if (!nativeMotion) cat.setCenter_(center());
    if (config.shade && !shadeBroken && now - shadeAt >= 67) shadeWork(() => {
      shadeAt = now;
      for (const e of entries) {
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
    if (!started) { started = true; x = points[0]; y = points[2] + (points[3] - points[2]) * 0.33; }
    x = clamp(x, points[0], points[1]); y = clamp(y, points[2], points[3]);
    if (!animation || changed || layout || reattach) {
      const now = Date.now();
      previous = now;
      pathAt = -Infinity;
      shadeAt = !animation ? now : -Infinity;
      cat.setCenter_(center());
      overlay.setHidden_(false);
      step(now);
    }
    if (!animation) animation = every(TICK, () => guarded(() => step(Date.now())));
    if (!ready) { ready = true; log('Tilcayo 1.1: Home Screen overlay ready', nativeMotion ? '(Core Animation)' : '(timer fallback)'); }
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
