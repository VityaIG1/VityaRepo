// Tilcayo 1.0 — a non-interactive Home Screen overlay. It never changes scenes or icon frames.
(() => {
  const ART = /* TILCAYO_ASSETS */ {};
  const SIDE = 64, STEP = 0.05, SHADE_TAG = 0x544c4359;
  const WALK = ['walk-0', 'walk-1', 'walk-0', 'walk-2'];
  const MODES = ['Patrol', 'DVD', 'Wander'];
  const app = () => cls('UIApplication').sharedApplication();
  const has = (obj, sel) => !!obj && !!obj.call('respondsToSelector:', sel);
  const same = (a, b) => !!a && !!b && (a === b || !!a.isEqual_(b));
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const rect = a => Array.isArray(a) && a.length === 4 && a.every(Number.isFinite) && a[2] > 0 && a[3] > 0;
  let enabled = true, inApp = false, overlay, cat, host, area, points, animation, probeTimer, previous, started;
  let entries = [], images = Object.create(null), config, lastError = '', ready = false, face = 0, imageName = '', iconScanned = 0;
  let failures = 0, shadeBroken = false;
  let x = 0, y = 0, dx = 1, dy = 0, turnAt = 0, lane = 0, phase = 0;

  function option(key, fallback, min, max) {
    const raw = pref(key), n = raw == null || raw === '' ? fallback : Number(raw);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  }
  function settings() {
    const raw = pref('mode'), old = config && config.mode;
    const mode = MODES.includes(raw) ? raw : MODES[Number(raw)] || 'Patrol';
    config = { mode, speed: option('speed', 80, 20, 240), gait: option('gait', 8, 2, 16),
      shade: pref('shade') == null || !!pref('shade'), radius: option('radius', 100, 45, 160) };
    if (mode !== old) { dx = 1; dy = mode === 'DVD' ? 0.72 : 0; turnAt = 0; }
    if (!config.shade) clearIcons();
    failures = 0; shadeBroken = false;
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
    for (const entry of entries) if (entry.shade) entry.shade.removeFromSuperview();
    entries = [];
    iconScanned = 0;
  }
  function hide() {
    if (animation) { animation(); animation = null; }
    if (overlay) overlay.setHidden_(true);
    clearIcons();
  }
  function home() {
    const a = app();
    const canReadFront = has(a, 'accessibilityFrontMostApplication');
    if (canReadFront ? !!a.accessibilityFrontMostApplication() : inApp) return null;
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
      cat.setBounds_([0, 0, SIDE, SIDE]);
      overlay.addSubview_(cat);
      whenGone(overlay, 'setHidden:', 1);
    }
    if (!same(root, host) || !same(overlay.superview(), root)) {
      overlay.removeFromSuperview();
      root.addSubview_(overlay);
      host = root;
      clearIcons();
    }
    overlay.setHidden_(false);
  }
  function range(w, h, safe, mode) {
    const margin = SIDE / 2;
    const pad = mode === 'DVD' ? [0, 0, 0, 0] : safe;
    const left = Math.min(w / 2, margin + pad[1]), right = Math.max(left, w - margin - pad[3]);
    const top = Math.min(h / 2, margin + pad[0]), bottom = Math.max(top, h - margin - pad[2]);
    return [left, right, top, bottom];
  }
  function bounce(pos, velocity, low, high) {
    if (high <= low) return [low, velocity];
    if (pos < low || (pos === low && velocity < 0)) return [clamp(2 * low - pos, low, high), Math.abs(velocity)];
    if (pos > high || (pos === high && velocity > 0)) return [clamp(2 * high - pos, low, high), -Math.abs(velocity)];
    return [pos, velocity];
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
        const angle = Math.random() * 2 * Math.PI;
        dx = Math.cos(angle); dy = Math.sin(angle);
        turnAt = now + 900 + Math.random() * 1700;
      }
      const norm = Math.hypot(dx, dy) || 1;
      [x, dx] = bounce(x + dx * distance / norm, dx, left, right);
      [y, dy] = bounce(y + dy * distance / norm, dy, top, bottom);
    }
    x = clamp(x, left, right); y = clamp(y, top, bottom);
  }
  function cacheIcons() {
    const list = views('SBIconView');
    if (!Array.isArray(list)) return;
    const window = host.window(), old = new Map(entries.map(e => [e.id, e])), fresh = [];
    for (const icon of list) {
      if (fresh.length >= 52) break;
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
      entry.bounds = b;
      entry.cx = r[0] + r[2] / 2; entry.cy = r[1] + r[3] / 2;
      entry.halfW = r[2] / 2; entry.halfH = r[3] / 2;
      if (entry.shade) {
        entry.shade.setFrame_(b);
        entry.shade.layer().setCornerRadius_(Math.min(b[2], b[3]) * 0.23);
      }
      fresh.push(entry);
    }
    const retained = new Set(fresh);
    for (const e of old.values()) if (e.shade && !retained.has(e)) e.shade.removeFromSuperview();
    entries = fresh;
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
    } else if (e.shade) {
      if (alpha === 0) { e.shade.removeFromSuperview(); e.shade = null; }
      else e.shade.setAlpha_(alpha);
    }
    e.opacity = alpha;
  }
  function step(now) {
    if (!points || !enabled || inApp) return;
    const dt = clamp((now - previous) / 1000, 0, 0.11);
    previous = now;
    move(dt, now);
    phase = (phase + dt * config.gait) % WALK.length;
    const key = WALK[Math.floor(phase)], direction = Math.abs(dx) < 0.06 ? (face || 1) : dx < 0 ? -1 : 1;
    if (key !== imageName) { cat.setImage_(image(key)); imageName = key; }
    if (face !== direction) { cat.setTransform_([direction, 0, 0, 1, 0, 0]); face = direction; }
    const bob = points[3] <= points[2] ? 0 : Math.abs(Math.sin(phase * Math.PI / 2)) * 2.5;
    cat.setCenter_([x, Math.max(points[2], y - bob)]);
    if (config.shade && !shadeBroken) shadeWork(() => {
      for (const e of entries) {
        const d = Math.hypot(Math.max(0, Math.abs(x - e.cx) - e.halfW), Math.max(0, Math.abs(y - e.cy) - e.halfH));
        const strength = Math.round(Math.max(0, 1 - d / config.radius) ** 1.55 * 15) / 20;
        if (e.opacity !== strength) changeCorners(e, strength);
      }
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
    if (failures >= 3) return;
    const root = enabled && home();
    if (!root) { if (animation || entries.length) hide(); return; }
    inApp = false;
    const bounds = root.bounds();
    if (!rect(bounds)) { hide(); return; }
    install(root);
    const lastArea = area;
    area = bounds;
    const safe = root.safeAreaInsets();
    points = range(bounds[2], bounds[3], Array.isArray(safe) && safe.length === 4 && safe.every(Number.isFinite) ? safe : [0, 0, 0, 0], config.mode);
    if (lastArea && (area[2] !== lastArea[2] || area[3] !== lastArea[3])) {
      x = x * area[2] / lastArea[2]; y = y * area[3] / lastArea[3];
      clearIcons();
    }
    if (!started) { started = true; x = points[0]; y = points[2] + (points[3] - points[2]) * 0.33; }
    const now = Date.now();
    if (config.shade && !shadeBroken && (!iconScanned || now - iconScanned >= 500)) { iconScanned = now; shadeWork(cacheIcons); }
    if (!animation) {
      previous = now;
      step(now);
      animation = every(STEP, () => guarded(() => step(Date.now())));
    }
    if (!ready) { ready = true; log('Tilcayo 1.0: Home Screen overlay ready'); }
  }
  settings();
  hook('SpringBoard', 'frontDisplayDidChange:', (self, orig, display) => {
    orig();
    guarded(() => {
      const identifier = has(display, 'bundleIdentifier') ? String(display.bundleIdentifier() || '') : '';
      inApp = !!identifier && identifier !== 'com.apple.springboard';
      if (inApp) hide(); else if (enabled) after(0.25, () => guarded(probe));
    });
  });
  function monitor() { if (!probeTimer) probeTimer = every(0.55, () => guarded(probe)); }
  onPrefs(() => guarded(() => { settings(); probe(); }));
  onSwitch(value => guarded(() => {
    enabled = !!value;
    if (!enabled) {
      if (probeTimer) { probeTimer(); probeTimer = null; }
      hide();
      if (overlay) overlay.removeFromSuperview();
      return;
    }
    inApp = false;
    settings(); monitor(); probe();
  }));
  after(0.35, () => guarded(() => { if (enabled) { monitor(); probe(); } }));
})();
