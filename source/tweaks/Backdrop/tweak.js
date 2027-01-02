// Backdrop 1.0 — a Material 3 Expressive edge-swipe back gesture for JinSB.
//
// How it works:
//  * Two narrow clear UIWindows (level 1099) sit along the left and right screen edges, below the status bar and
//    above the Dock safe area. Each one carries a UIPanGestureRecognizer and takes every touch that starts on it;
//    the rest of the screen stays untouched, so icons and page swipes keep working.
//  * A separate full-screen clear window (level 100000000, user interaction off) draws the drop above everything.
//  * Dragging inward grows a glass teardrop with an arrow at the edge. The drop follows the finger and
//    stretches with the distance and the speed of the drag.
//  * Letting go past the threshold runs "back": it closes an open folder, leaves the App Switcher or turns
//    the Home Screen back to the previous page. A short release springs the drop back to the edge.
//  * The settings screen is drawn in code in Material style and opened from the tweak's settings
//    ("Backdrop settings screen: Open"). The Light / Dark theme recolors it live, without a restart.
//  * JinSB runs a source script in SpringBoard; a tweak for one app needs "app" in its package.json. The Apps card
//    on the settings screen writes such a package for any installed app the user picks, and the same script then
//    runs inside that app: the gesture pops its navigation stack or dismisses the presented screen.
(() => {
  'use strict';

  // ---------- small helpers ----------
  const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
  const mix = (a, b, t) => a + (b - a) * t;
  const mixC = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
  const easeOut = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const easeInOut = t => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  const easeBack = t => { t = clamp(t, 0, 1); const c = 1.4; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
  const easeIn = t => { const x = clamp(t, 0, 1); return x * x * x; };
  const now = () => Date.now();
  const wave = t => Math.sin(Math.PI * clamp(t, 0, 1));

  let lastError = '';
  function note(error) { const s = String(error); if (s !== lastError) { lastError = s; log('Backdrop:', s); } }
  function safe(fn) { try { return fn(); } catch (error) { note(error); return undefined; } }
  function klass(name) { try { return cls(name); } catch (_) { return null; } }
  function has(o, sel) {
    if (!o) return false;
    // A wrapped Objective-C object answers a function for every name, so only it can say what it has.
    try { if (typeof o.respondsToSelector_ === 'function') return !!o.respondsToSelector_(sel); } catch (_) {}
    try { return typeof o[sel.replace(/:/g, '_')] === 'function'; } catch (_) { return false; }
  }
  function read(o, sel, ...args) {
    if (!o) return null;
    try { const m = o[sel.replace(/:/g, '_')]; return typeof m === 'function' ? m.apply(o, args) : null; } catch (_) { return null; }
  }
  function same(a, b) { try { return !!a && !!b && a.hash() === b.hash(); } catch (_) { return a === b; } }
  function toList(value) {
    if (!value) return [];
    if (Array.isArray(value)) return value;
    const out = [];
    try { if (has(value, 'count') && has(value, 'objectAtIndex:')) { const n = Math.min(80, Number(value.count())); for (let i = 0; i < n; i++) out.push(value.objectAtIndex_(i)); } } catch (_) {}
    return out;
  }
  const rgba = (c, a) => klass('UIColor').colorWithRed_green_blue_alpha_(c[0], c[1], c[2], a === undefined ? 1 : a);
  const cg = (c, a) => { const u = rgba(c, a); return u ? u.CGColor() : null; };

  // ---------- preferences ----------
  const SIDES = ['Both', 'Left', 'Right'];
  const local = Object.create(null);
  let storePath = '';
  function loadLocal() {
    try {
      let dir = String(pref('_documents') || ''); if (!dir) return;
      dir = dir.replace(/\/Documents$/, '/Library/Backdrop');
      try {
        const fm = klass('NSFileManager').defaultManager();
        if (fm && has(fm, 'createDirectoryAtPath:withIntermediateDirectories:attributes:error:'))
          fm.createDirectoryAtPath_withIntermediateDirectories_attributes_error_(dir, true, null, null);
      } catch (_) {}
      storePath = dir + '/settings.plist';
      const d = klass('NSDictionary').dictionaryWithContentsOfFile_(storePath);
      if (d) for (const k of ['enabled', 'sensitivity', 'side', 'animation', 'theme']) {
        const v = read(d, 'objectForKey:', k); if (v == null) continue;
        local[k] = typeof v === 'object' && has(v, 'description') ? String(v.description()) : v;
      }
    } catch (_) {}
  }
  function saveLocal() {
    if (!storePath) return;
    try {
      const d = klass('NSMutableDictionary').dictionary();
      for (const k of Object.keys(local)) read(d, 'setObject:forKey:', String(local[k]), k);
      read(d, 'writeToFile:atomically:', storePath, true);
    } catch (_) {}
  }
  function setPref(k, v) { local[k] = v; saveLocal(); }
  function prefRaw(k) { const v = (k in local) ? local[k] : pref(k); return v == null ? '' : String(v).trim(); }
  function settings() {
    const raw = k => prefRaw(k);
    const flag = (k, fallback) => { const v = raw(k); return v === '' ? fallback : !/^(false|0|no|off)$/i.test(v); };
    const num = (k, fallback, lo, hi) => { const v = raw(k), n = Number(v); return v !== '' && Number.isFinite(n) ? clamp(n, lo, hi) : fallback; };
    return {
      enabled: flag('enabled', true),
      sensitivity: num('sensitivity', 50, 20, 100),
      side: SIDES.find(s => s.toLowerCase() === raw('side').toLowerCase()) || 'Both',
      animation: flag('animation', true),
      theme: /^light$/i.test(raw('theme')) ? 'Light' : 'Dark'
    };
  }

  // Material 3 Expressive palettes. The overlay and the settings screen share them.
  const THEME = {
    Dark: {
      bg: [0.086, 0.082, 0.098], surface: [0.149, 0.137, 0.173], surface2: [0.216, 0.200, 0.251],
      on: [0.953, 0.937, 0.965], onVar: [0.784, 0.761, 0.804], accent: [0.816, 0.737, 0.984],
      onAccent: [0.208, 0.114, 0.361], track: [0.302, 0.278, 0.353], off: [0.243, 0.224, 0.298], offKnob: [0.753, 0.741, 0.780],
      dropFill: [0.098, 0.098, 0.118, 0.94], dropArrow: [0.980, 0.980, 0.992, 1], dropShadow: 0.42
    },
    Light: {
      bg: [0.984, 0.976, 0.965], surface: [0.953, 0.937, 0.918], surface2: [0.910, 0.886, 0.875],
      on: [0.118, 0.106, 0.122], onVar: [0.420, 0.404, 0.443], accent: [0.404, 0.314, 0.643],
      onAccent: [1, 1, 1], track: [0.851, 0.827, 0.835], off: [0.804, 0.776, 0.792], offKnob: [0.980, 0.980, 0.984],
      dropFill: [0.992, 0.992, 1, 0.97], dropArrow: [0.110, 0.110, 0.133, 1], dropShadow: 0.20
    }
  };

  // ---------- state ----------
  let switched = true;          // the tweak's switch in JinSB
  let config = null;
  let win = null, hostView = null, layers = null, strips = null;
  let viewW = 0, viewH = 0, safeTop = 0, safeBottom = 0;
  let g = null;                 // the running gesture
  let driver = null, tweens = [], hapticGen = null;
  let panel = null, preview = null, actions = null, tagSeq = 0, stopProbe = null, appsOpen = false, jinsbCache = '';
  let ready = false;
  let sheetWin = null, sheetRoot = null;

  const palette = () => THEME[(config && config.theme) || 'Dark'] || THEME.Dark;
  const dropRadius = () => clamp(Math.min(viewW, viewH) * 0.052, 26, 40);
  const edgeWidth = () => clamp(viewW * 0.06, 22, 40);
  const threshold = () => viewW * mix(0.30, 0.10, (config.sensitivity - 20) / 80);

  // ---------- the screen ----------
  const mainBundle = () => { try { const b = klass('NSBundle').mainBundle(); return String((b && b.bundleIdentifier()) || ''); } catch (_) { return ''; } };
  const inApp = () => { const id = mainBundle(); return !!id && id !== 'com.apple.springboard'; };
  function topController(root) {
    let c = root;
    for (let i = 0; c && i < 16; i++) {
      const p = read(c, 'presentedViewController'); if (p) { c = p; continue; }
      const sel = read(c, 'selectedViewController'); if (sel && !same(sel, c)) { c = sel; continue; }
      break;
    }
    return c;
  }
  function appHost() {
    const app = klass('UIApplication').sharedApplication();
    const key = read(app, 'keyWindow') || toList(read(app, 'windows'))[0];
    if (!key) return null;
    const root = read(key, 'rootViewController'); if (!root) return null;
    const scene = read(key, 'windowScene');
    return { root, controller: topController(root) || root, scene, app };
  }
  function home() {
    if (inApp()) return appHost();
    const app = klass('UIApplication').sharedApplication();
    const fb = frontBundle();
    if (fb && fb !== 'com.apple.springboard') return null;
    const lock = read(klass('SBLockScreenManager'), 'sharedInstance');
    if (read(lock, 'isUILocked')) return null;
    const scene = read(read(app, 'windowSceneManager'), 'embeddedDisplayWindowScene');
    const controller = read(read(scene, 'homeScreenController'), 'homeScreenViewController');
    const root = read(controller, 'viewIfLoaded');
    if (!root || root.isHidden() || !root.window()) return null;
    return { root, controller, scene, app };
  }

  // ---------- the cookie shape ----------
  const COOKIE = 9; // nine lobes, like the Material 3 Expressive cookie
  // Canonical drop: tip at (0, 0), head centre at (D, 0), then moved to (cx, cy) and mirrored for the right edge.
  function transformFor(cx, cy, dir, D) { return dir > 0 ? [1, 0, 0, 1, cx - D, cy] : [-1, 0, 0, 1, cx + D, cy]; }
  function dropPath(cx, cy, r, D, dir) {
    const Path = klass('UIBezierPath'); if (!Path) return null;
    D = Math.max(D, r * 1.02);
    const L = Math.sqrt(D * D - r * r), xt = r * r / D, yt = r * L / D, tx = D - xt, c1 = D * 0.2, aTop = Math.atan2(-yt, -xt);
    const p = Path.bezierPath();
    p.moveToPoint_([0, 0]);
    p.addCurveToPoint_controlPoint1_controlPoint2_([tx, -yt], [c1, -yt * 0.03], [tx * 0.52, -yt * 0.52]);
    p.addArcWithCenter_radius_startAngle_endAngle_clockwise_([D, 0], r, aTop, -aTop, true);
    p.addCurveToPoint_controlPoint1_controlPoint2_([0, 0], [tx * 0.52, yt * 0.52], [c1, yt * 0.03]);
    p.closePath();
    p.applyTransform_(transformFor(cx, cy, dir, D));
    return p;
  }
  function arrowPath(cx, cy, r, D, dir, half, wing) {
    const Path = klass('UIBezierPath'); if (!Path) return null;
    const p = Path.bezierPath(), head = D + half, tail = D - half;
    p.moveToPoint_([tail, 0]); p.addLineToPoint_([head, 0]);
    p.moveToPoint_([head - wing, -wing * 0.92]); p.addLineToPoint_([head, 0]); p.addLineToPoint_([head - wing, wing * 0.92]);
    p.applyTransform_(transformFor(cx, cy, dir, D));
    return p;
  }
  // The drop is a Material 3 Expressive cookie: nine rounded lobes around a centre disc, all plain circular
  // UIViews, with an arrow image on top. Core Graphics paths and colours are not kept from a script
  // (SpringBoard frees them), so none are used here.
  function makeLayers(host) {
    const V = klass('UIView'); if (!V) { note(new Error('UIView is not available')); return null; }
    const parent = host || win; if (!parent) { note(new Error('the drop window has no view')); return null; }
    const L = {};
    for (const key of ['ring', 'drop', 'arrow']) {
      const v = V.alloc().initWithFrame_([0, 0, 1, 1]);
      v.setHidden_(true); v.setAlpha_(0);
      if (has(v, 'setUserInteractionEnabled:')) v.setUserInteractionEnabled_(false);
      parent.addSubview_(v);
      L[key] = v;
    }
    L.lobes = [];
    for (let i = 0; i < COOKIE; i++) {
      const lobe = V.alloc().initWithFrame_([0, 0, 1, 1]);
      lobe.setHidden_(true); lobe.setAlpha_(0);
      if (has(lobe, 'setUserInteractionEnabled:')) lobe.setUserInteractionEnabled_(false);
      parent.addSubview_(lobe);
      L.lobes.push(lobe);
    }
    let glyph = null;
    try {
      const Img = klass('UIImage');
      if (Img && has(Img, 'systemImageNamed:')) glyph = Img.systemImageNamed_('chevron.left');
    } catch (_) {}
    if (glyph) {
      const iv = klass('UIImageView').alloc().initWithImage_(glyph);
      if (iv) {
        iv.setHidden_(true); iv.setAlpha_(0);
        if (has(iv, 'setContentMode:')) iv.setContentMode_(1);
        if (has(iv, 'setUserInteractionEnabled:')) iv.setUserInteractionEnabled_(false);
        parent.addSubview_(iv);
        L.arrow.removeFromSuperview();
        L.arrow = iv;
      }
    } else {
      const lab = klass('UILabel').alloc().initWithFrame_([0, 0, 1, 1]);
      if (lab) {
        lab.setText_('←');
        lab.setTextAlignment_(1);
        lab.setHidden_(true); lab.setAlpha_(0);
        if (has(lab, 'setUserInteractionEnabled:')) lab.setUserInteractionEnabled_(false);
        parent.addSubview_(lab);
        L.arrow.removeFromSuperview();
        L.arrow = lab;
      }
    }
    return L;
  }
  function paint(m) {
    const L = m.layers; if (!L) return;
    const pal = palette(), idle = !(m.alpha > 0.01);
    const cx = m.cx, cy = m.cy, r = Math.max(2, m.r);
    if (idle) {
      for (const key of ['ring', 'drop', 'arrow']) { L[key].setHidden_(true); L[key].setAlpha_(0); }
      if (L.lobes) for (const v of L.lobes) { v.setHidden_(true); v.setAlpha_(0); }
      return;
    }
    // While dragging the cookie stays round; only the release animation squashes it (m.sx) and pulls the
    // lobes in (m.spread), so it can be swallowed by the edge instead of fading away.
    const stretch = m.sx === undefined ? 1 : Math.max(0.04, m.sx);
    const spread = m.spread === undefined ? 1 : Math.max(0, m.spread);
    const ringMul = m.ringR === undefined ? 1 : Math.max(0.2, m.ringR);
    const body = rgba(pal.dropFill, pal.dropFill[3]);
    const ringOn = m.ring > 0.02, pad = Math.max(2, r * 0.16);
    L.ring.setHidden_(!ringOn); L.ring.setAlpha_(ringOn ? m.alpha * clamp(m.ring, 0, 1) : 0);
    if (ringOn) {
      const rr = (r + pad) * ringMul;
      L.ring.setBackgroundColor_(rgba(pal.accent, 1));
      L.ring.setFrame_([cx - rr, cy - rr, rr * 2, rr * 2]);
      L.ring.layer().setCornerRadius_(rr);
    }
    const orbit = r * 0.62 * spread, lobeR = r * 0.4 * (0.45 + 0.55 * Math.min(1, spread)), core = r * 0.68;
    L.drop.setHidden_(false); L.drop.setAlpha_(m.alpha);
    L.drop.setBackgroundColor_(body);
    L.drop.setFrame_([cx - core * stretch, cy - core, core * stretch * 2, core * 2]);
    L.drop.layer().setCornerRadius_(core);
    const lobes = L.lobes || [];
    for (let i = 0; i < lobes.length; i++) {
      const a = -Math.PI / 2 + i * Math.PI * 2 / lobes.length, v = lobes[i];
      const lx = cx + Math.cos(a) * orbit * stretch, ly = cy + Math.sin(a) * orbit;
      v.setHidden_(false); v.setAlpha_(m.alpha);
      v.setBackgroundColor_(body);
      v.setFrame_([lx - lobeR * stretch, ly - lobeR, lobeR * stretch * 2, lobeR * 2]);
      v.layer().setCornerRadius_(lobeR);
    }
    const a = Math.round(r * 1.02);
    L.arrow.setHidden_(false); L.arrow.setAlpha_(m.alpha);
    L.arrow.setFrame_([cx - a / 2, cy - a / 2, a, a]);
    if (has(L.arrow, 'setTintColor:')) L.arrow.setTintColor_(rgba(pal.dropArrow, 1));
    else if (has(L.arrow, 'setTextColor:')) L.arrow.setTextColor_(rgba(pal.dropArrow, 1));
    if (has(L.arrow, 'setTransform:')) L.arrow.setTransform_(m.dir > 0 ? [1, 0, 0, 1, 0, 0] : [-1, 0, 0, -1, 0, 0]);
  }
  function hideLayers() {
    if (!layers) return;
    for (const key of ['ring', 'drop', 'arrow']) safe(() => { layers[key].setHidden_(true); layers[key].setAlpha_(0); });
    if (layers.lobes) for (const v of layers.lobes) safe(() => { v.setHidden_(true); v.setAlpha_(0); });
  }

  // ---------- animation driver ----------
  function tween(ms, fn, ease, done) { tweens.push({ t0: now(), ms, fn, ease: ease || easeOut, done }); startDriver(); }
  function startDriver() { if (!driver) driver = every(1 / 60, () => safe(drive)); }
  function stopDriver() { if (driver) { driver(); driver = null; } }
  const busy = () => !!g || tweens.length > 0 || !!preview;
  function drive() {
    const t = now();
    if (g) {
      if (g.phase === 'drag') {
        // The cookie stays anchored to the edge where the swipe began: it leans only a little inward
        // as the drag grows and barely follows the finger vertically.
        const R = dropRadius(), pn = clamp(g.p, 0, 1);
        const tx = g.edge + g.dir * R * (0.62 + 0.45 * pn);
        const ty = clamp(g.y0 + (g.fy - g.y0) * 0.16, safeTop + R * 1.1, viewH - safeBottom - R * 1.1);
        g.cx += (tx - g.cx) * 0.22; g.cy += (ty - g.cy) * 0.16;
        g.alpha = Math.min(1, g.alpha + 0.24);
        g.ring += ((g.armed ? 1 : 0) - g.ring) * 0.35;
        if (t - g.lt > 70) g.v *= 0.82;
        render();
      } else releaseStep(t);
    }
    if (tweens.length) {
      for (const w of tweens.slice()) {
        const q = clamp((t - w.t0) / w.ms, 0, 1);
        safe(() => w.fn(w.ease(q)));
        if (q >= 1) { tweens = tweens.filter(x => x !== w); if (w.done) safe(w.done); }
      }
    }
    if (preview) previewStep(t);
    if (!busy()) stopDriver();
  }
  function render() {
    if (!g) return;
    if (!g.draw) { hideLayers(); return; }
    if (!layers) return;
    const T = now(), R = dropRadius();
    const appear = easeOut(clamp((T - g.t0) / 160, 0, 1)), pn = clamp(g.p, 0, 1), sp = clamp(g.v / 1300, 0, 1);
    const pulse = g.armT ? wave((T - g.armT) / 240) : 0;
    const shrink = g.shrink === undefined ? 1 : g.shrink;
    const r = R * (0.55 + 0.45 * appear) * (0.86 + 0.18 * Math.min(1.2, g.p)) * (1 + 0.05 * sp) * (g.grow + 0.08 * pulse) * shrink;
    const reach = Math.abs(g.cx - g.edge);
    const D = Math.max(r * 1.02, Math.min(reach - r * 0.12, r * (2.6 + 1.0 * sp + 0.7 * pn)));
    paint({
      layers, cx: g.cx, cy: g.cy, r, D, dir: g.dir, alpha: g.alpha, ring: g.ring,
      sx: g.sx, spread: g.spread, ringR: g.ringR,
      half: r * clamp(0.42 + 0.16 * pn + 0.14 * sp, 0.42, 0.82), wing: r * (0.3 + 0.12 * pn), lw: Math.max(2.5, r * (0.17 + 0.05 * pn))
    });
  }
  function releaseStep(t) {
    const commit = g.phase === 'commit';
    const q = clamp((t - g.rt) / (commit ? 300 : 270), 0, 1);
    if (commit) {
      // Go back: the cookie swells for a moment, then the edge pulls it in. It is squashed flat against the
      // edge, its lobes collapse into the core and the ring spreads out — it vanishes by leaving the screen,
      // not by fading, so nothing turns into a flat dissolve.
      const pull = clamp((q - 0.16) / 0.84, 0, 1), e = easeInOut(pull), run = easeIn(pull);
      g.grow = 1 + 0.12 * wave(clamp(q / 0.3, 0, 1));
      g.p = mix(g.p0, 1.25, clamp(q * 1.7, 0, 1));
      g.cx = mix(g.c0, g.edge + g.dir * dropRadius() * 0.08, e);
      g.sx = mix(1, 0.1, run);
      g.spread = mix(1, 0.08, e);
      g.shrink = mix(1, 0.34, e);
      g.ring = clamp(1 - pull * 1.7, 0, 1);
      g.ringR = 1 + 1.7 * easeOut(pull);
      g.alpha = q < 0.88 ? 1 : 1 - clamp((q - 0.88) / 0.12, 0, 1);
    } else {
      // Not far enough: it springs back to the edge with a short squash, then it is gone.
      const e = easeBack(q), home = dropRadius() * 0.45;
      g.cx = mix(g.c0, g.edge + g.dir * home, e);
      g.p = mix(g.p0, 0, q);
      g.sx = mix(1, 0.6, wave(clamp(q * 1.25, 0, 1)));
      g.spread = 1;
      g.ring = clamp(1 - q * 1.4, 0, 1);
      g.ringR = 1;
      g.shrink = 1;
      g.alpha = q < 0.66 ? Math.max(0, g.a0) : Math.max(0, g.a0) * (1 - (q - 0.66) / 0.34);
    }
    render();
    if (q >= 1) finishGesture();
  }
  function finishGesture() { g = null; hideLayers(); }

  // ---------- gesture input ----------
  function haptic(style) {
    safe(() => {
      const Gen = klass('UIImpactFeedbackGenerator'); if (!Gen) return;
      if (!hapticGen) { hapticGen = Gen.alloc().initWithStyle_(style === undefined ? 1 : style); read(hapticGen, 'prepare'); }
      read(hapticGen, 'impactOccurred');
    });
  }
  function stripWidth() { return clamp(edgeWidth() + 6, 26, 48); }
  function stripTop() { return Math.max(84, safeTop + 44); }
  function stripBottom() { return Math.max(44, safeBottom + 10); }
  function beginGesture(fromLeft, p) {
    if (g || !config || !config.enabled) return;
    if (fromLeft && config.side === 'Right') return;
    if (!fromLeft && config.side === 'Left') return;
    const dir = fromLeft ? 1 : -1, edge = fromLeft ? 0 : viewW, R = dropRadius();
    g = {
      dir, edge, draw: !!config.animation, x0: p[0], y0: p[1], fx: p[0], fy: p[1], lx: p[0], lt: now(), v: 0,
      cx: edge + dir * R * 0.62, cy: clamp(p[1], safeTop + R * 1.1, viewH - safeBottom - R * 1.1),
      p: 0, phase: 'drag', t0: now(), armT: 0, ring: 0, grow: 1, alpha: 0, armed: false,
      sx: 1, spread: 1, shrink: 1, ringR: 1
    };
    startDriver();
    if (g.draw) render();
  }
  function update(p) {
    const t = now(), dt = Math.max(1, t - g.lt), vx = (p[0] - g.lx) / dt * 1000;
    g.v += (Math.abs(vx) - g.v) * clamp(dt / 60, 0.15, 1);
    g.lx = p[0]; g.lt = t; g.fx = p[0]; g.fy = p[1];
    const d = g.dir * (p[0] - g.x0);
    g.p = Math.max(0, d) / threshold();
    if (g.p < 0.08 && Math.abs(p[1] - g.y0) > 28 && Math.abs(d) < 14) { release(false); return; }
    if (!g.armed && g.p >= 1) { g.armed = true; g.armT = t; haptic(1); }
    else if (g.armed && g.p < 0.92) g.armed = false;
  }
  function release(commit) {
    const t = now();
    g.phase = commit ? 'commit' : 'cancel'; g.rt = t; g.c0 = g.cx; g.a0 = g.alpha; g.p0 = g.p;
    if (!g.draw) { if (commit) safe(performBack); finishGesture(); return; }
    if (commit) { g.armed = true; g.armT = g.armT || t; safe(performBack); }
  }
  function onPan(sender) {
    if (!strips || !config) return;
    const view = read(sender, 'view'), left = !!view && same(view, strips.left);
    if (!left && !(view && same(view, strips.right))) return;
    const st = Number(read(sender, 'state'));
    const lp = read(sender, 'locationInView:', view);
    if (!Array.isArray(lp) || lp.length < 2) return;
    const p = [left ? Number(lp[0]) : viewW - stripWidth() + Number(lp[0]), stripTop() + Number(lp[1])];
    if (st === 1) {
      const tr = read(sender, 'translationInView:', view);
      const tx = Array.isArray(tr) ? Number(tr[0]) || 0 : 0, ty = Array.isArray(tr) ? Number(tr[1]) || 0 : 0;
      beginGesture(left, [p[0] - tx, p[1] - ty]);
    }
    else if (st === 2) { if (g) update(p); }
    else if (st === 3) { if (g && g.phase === 'drag') { update(p); if (g && g.phase === 'drag' && g.p) release(g.armed || g.p >= 1); } }
    else if (st >= 4) { if (g && g.phase === 'drag') release(false); }
  }

  // ---------- what "back" does ----------
  function sbIcons() { const C = klass('SBIconController'); return read(C, 'sharedInstanceIfExists') || read(C, 'sharedInstance'); }
  function visibleChain(v) {
    for (let x = v, i = 0; x && i < 24; i++) {
      if ((has(x, 'isHidden') && x.isHidden()) || (has(x, 'alpha') && Number(x.alpha()) < 0.02)) return false;
      x = read(x, 'superview');
    }
    return true;
  }
  function folderOpen() { try { return toList(views('SBFolderView')).some(visibleChain); } catch (_) { return false; } }
  function switcherActive(scene) {
    const checks = [read(klass('SBMainSwitcherControllerCoordinator'), 'sharedInstanceIfExists'), read(klass('SBMainSwitcherViewController'), 'sharedInstanceIfExists'), read(scene, 'switcherController')];
    for (const sw of checks) {
      if (!sw) continue;
      for (const sel of ['isAnySwitcherVisible', 'isMainSwitcherVisible', 'isAppSwitcherShowing']) { if (has(sw, sel) && sw[sel.replace(/:/g, '_')]()) return true; }
      const mode = Number(read(sw, 'unlockedEnvironmentMode'));
      if (Number.isFinite(mode) && mode !== 1) return true;
    }
    return false;
  }
  function pagerOf(h) {
    const icons = sbIcons();
    for (const owner of [h.controller, read(h.controller, 'iconManager'), icons, read(icons, 'iconManager')]) {
      const view = read(read(owner, 'rootFolderController'), 'rootFolderView');
      for (let v = view, i = 0; v && i < 32; i++, v = read(v, 'superview')) if (same(v, h.root)) return view;
    }
    return toList(read(klass('SBFolderView'), 'x')).find(v => same(read(v, 'window'), read(h.root, 'window'))) || null;
  }
  function closeFolder(icons) {
    const folder = toList(views('SBFolderView')).find(visibleChain);
    const targets = [];
    if (icons) {
      targets.push(read(icons, 'openFolderController'), icons, read(icons, 'iconManager'));
    }
    if (folder) targets.push(read(folder, 'folderController'), read(folder, '_folderController'));
    const calls = [
      ['closeFolderAnimated:', [true]],
      ['closeFolderAnimated:completion:', [true, null]],
      ['_closeFolderAnimated:', [true]],
      ['dismissFolderAnimated:', [true]],
      ['popFolderAnimated:', [true]],
      ['closeFolder', []]
    ];
    for (const t of targets) {
      if (!t) continue;
      for (const [sel, args] of calls) {
        if (!has(t, sel)) continue;
        try { t.call(sel, ...args); return true; } catch (_) {}
      }
    }
    return false;
  }
  function closeSwitcher() {
    for (const sw of [read(klass('SBMainSwitcherControllerCoordinator'), 'sharedInstanceIfExists'), read(klass('SBMainSwitcherViewController'), 'sharedInstanceIfExists')]) {
      if (!sw) continue;
      for (const sel of ['dismissSwitcherAnimated:', 'dismissSwitcherNoninteractivelyAnimated:']) {
        if (has(sw, sel)) { try { sw.call(sel, true); return true; } catch (_) {} }
      }
    }
    return false;
  }
  function previousPage(h) {
    const pager = pagerOf(h);
    const s = read(pager, 'scrollView'); if (!s) return false;
    const off = read(s, 'contentOffset'), b = read(s, 'bounds');
    if (!Array.isArray(off) || !Array.isArray(b) || !(b[2] > 50)) return false;
    const pageW = b[2];
    if (off[0] <= pageW * 0.5) return false;
    const next = Math.max(0, Math.floor((off[0] + pageW * 0.5) / pageW - 1) * pageW);
    if (has(s, 'setContentOffset:animated:')) s.setContentOffset_animated_([next, off[1]], true);
    else read(s, 'setContentOffset:', [next, off[1]]);
    return true;
  }
  // Every controller on screen, outermost first. Apps such as YouTube nest their screens as child controllers.
  function controllerTree(root) {
    const out = [];
    const visit = (c, depth) => {
      if (!c || depth > 12 || out.length >= 200) return;
      out.push({ c, depth });
      for (const child of toList(read(c, 'childViewControllers'))) visit(child, depth + 1);
      const p = read(c, 'presentedViewController');
      if (p && !same(read(p, 'presentingViewController'), read(c, 'parentViewController'))) visit(p, depth + 1);
    };
    visit(root, 0);
    return out;
  }
  const onScreen = c => { const v = read(c, 'viewIfLoaded'); return !!v && !!read(v, 'window') && visibleChain(v); };
  // A button the app itself offers for leaving a screen. A player's collapse button counts even while
  // the player controls are faded out; a plain Back button has to be visible.
  function pressLeaveButton(window) {
    const queue = [window], found = [null, null];
    for (let n = 0; queue.length && n < 4000; n++) {
      const v = queue.shift();
      for (const child of toList(read(v, 'subviews'))) queue.push(child);
      if (!has(v, 'sendActionsForControlEvents:')) continue;
      const name = [read(v, 'accessibilityIdentifier'), read(v, 'accessibilityLabel')].map(x => x == null ? '' : String(x));
      if (name.some(x => /collapse|minimi[sz]e|свернуть/i.test(x))) { found[0] = found[0] || { v, name }; }
      else if (name.some(x => /^(back|назад)$|back[._-]?button/i.test(x)) && visibleChain(v)) found[1] = found[1] || { v, name };
    }
    const hit = found[0] || found[1];
    if (!hit) return false;
    log('Backdrop: pressing ' + hit.name.filter(Boolean).join(' / '));
    hit.v.sendActionsForControlEvents_(64);
    return true;
  }
  function appBack() {
    const app = klass('UIApplication').sharedApplication();
    const key = read(app, 'keyWindow') || toList(read(app, 'windows'))[0];
    const root = read(key, 'rootViewController'); if (!root) return false;
    const top = topController(root);
    if (top && !same(top, root) && read(top, 'presentingViewController') && has(top, 'dismissViewControllerAnimated:completion:')) { top.dismissViewControllerAnimated_completion_(true, null); return true; }
    const tree = controllerTree(root);
    // The deepest visible navigation stack first.
    for (const node of tree.slice().sort((a, b) => b.depth - a.depth)) {
      const stack = toList(read(node.c, 'viewControllers'));
      if (stack.length > 1 && has(node.c, 'popViewControllerAnimated:') && onScreen(node.c)) { node.c.popViewControllerAnimated_(true); return true; }
    }
    if (pressLeaveButton(key)) return true;
    // Nothing matched: list the screens, so the right one can be handled by name.
    for (const node of tree.slice(0, 40)) {
      const m = /^<([A-Za-z0-9_.]+)/.exec(String(read(node.c, 'description') || ''));
      log('Backdrop: screen ' + '. '.repeat(node.depth) + (m ? m[1] : '?') + (onScreen(node.c) ? '' : ' (hidden)'));
    }
    return false;
  }
  function performBack() {
    if (inApp()) { safe(() => { log(appBack() ? 'Backdrop: back in ' + mainBundle() : 'Backdrop: nothing to go back to'); }); return; }
    safe(() => {
      const h = home(); if (!h) return;
      if (folderOpen()) {
        if (closeFolder(sbIcons())) { log('Backdrop: closed the folder'); return; }
        log('Backdrop: folder close is not available on this iOS');
      }
      if (switcherActive(h.scene) && closeSwitcher()) { log('Backdrop: left the App Switcher'); return; }
      if (previousPage(h)) { log('Backdrop: previous Home Screen page'); return; }
      log('Backdrop: nothing to go back to');
    });
  }

  // ---------- window ----------
  // Is SpringBoard the app in front? In a third-party app the edge swipe belongs to iOS itself.
  // Asked for once per run: if the system does not answer, SpringBoard is taken as the app in front.
  let frontQuery = true;
  function frontBundle() {
    if (!frontQuery) return '';
    try {
      const app = klass('UIApplication').sharedApplication();
      if (!app || !has(app, 'accessibilityFrontMostApplication')) { frontQuery = false; return ''; }
      const front = app.accessibilityFrontMostApplication();
      if (!front || !has(front, 'bundleIdentifier')) { frontQuery = false; return ''; }
      return String(front.bundleIdentifier() || '');
    } catch (_) { frontQuery = false; return ''; }
  }
  function springboardFront() {
    if (inApp()) return true;
    const fb = frontBundle();
    return !fb || fb === 'com.apple.springboard';
  }
  function currentScene() {
    if (inApp()) { const h = appHost(); return h && h.scene; }
    const app = klass('UIApplication').sharedApplication();
    const mgr = read(app, 'windowSceneManager');
    return read(mgr, 'embeddedDisplayWindowScene') || read(mgr, 'activeDisplayWindowScene');
  }
  function probe() {
    if (!hookedShortcuts) safe(hookShortcuts);
    config = settings();
    if (!hookedShortcuts && hookTries < 120) hookShortcuts();
    if (!switched || !config.enabled) { hideAll(); return; }
    // The Inject card belongs to the Home Screen: it goes away on lock or when an app comes forward.
    if (panel && panel.mode === 'apply' &&
      (!springboardFront() || read(read(klass('SBLockScreenManager'), 'sharedInstance'), 'isUILocked'))) closePanel(true);
    if (panel) { hideWin(); return; }
    const scene = currentScene();
    if (!scene) { hideWin(); return; }
    if (!ensureWin(scene)) return;
    if (!ensureStrips(scene)) return;
    const front = springboardFront();
    strips.left.setHidden_(config.side === 'Right' || !front);
    strips.right.setHidden_(config.side === 'Left' || !front);
    if (win.isHidden()) win.setHidden_(false);
    if (!ready) { ready = true; log('Backdrop 1.0: ready' + (front ? '' : ', SpringBoard is not in front')); }
  }
  // The drop window is made the way the working JinSB overlays make theirs: initWithWindowScene:, a root view
  // controller and the shape layers on that controller's view.
  function ensureWin(scene) {
    const screen = read(scene, 'screen'), b = screen ? read(screen, 'bounds') : null;
    if (Array.isArray(b) && b.length >= 4) { viewW = Number(b[2]) || viewW; viewH = Number(b[3]) || viewH; }
    if (!viewW || !viewH) return false;
    if (!win) {
      const clear = klass('UIColor').clearColor();
      try { win = klass('UIWindow').alloc().initWithWindowScene_(scene); } catch (_) { win = null; }
      if (!win) { note(new Error('no drop window')); return false; }
      win.setFrame_([0, 0, viewW, viewH]);
      win.setBackgroundColor_(clear);
      if (has(win, 'setOpaque:')) win.setOpaque_(false);
      if (has(win, 'setUserInteractionEnabled:')) win.setUserInteractionEnabled_(false);
      win.setWindowLevel_(1999);
      const page = klass('UIViewController').alloc().init();
      if (page) {
        const pv = page.view();
        if (pv) {
          pv.setFrame_([0, 0, viewW, viewH]);
          pv.setBackgroundColor_(clear);
          if (has(pv, 'setUserInteractionEnabled:')) pv.setUserInteractionEnabled_(false);
          win.setRootViewController_(page);
          hostView = pv;
        }
      }
      const si = read(hostView || win, 'safeAreaInsets');
      if (Array.isArray(si) && si.length === 4) { safeTop = Number(si[0]) || safeTop; safeBottom = Number(si[2]) || safeBottom; }
      win.setHidden_(true);
      layers = makeLayers(hostView || win);
      if (!layers) return false;
    } else if (viewW !== win.bounds()[2] || viewH !== win.bounds()[3]) {
      win.setFrame_([0, 0, viewW, viewH]);
      if (hostView) hostView.setFrame_([0, 0, viewW, viewH]);
      for (const key of ['ring', 'drop', 'arrow']) layers[key].setFrame_([0, 0, viewW, viewH]);
      if (layers.lobes) for (const v of layers.lobes) v.setFrame_([0, 0, viewW, viewH]);
    }
    return true;
  }
  // Two narrow windows along the screen edges hold the pan recognisers: a strip takes every touch that starts on it.
  function ensureStrips(scene) {
    if (!actions) return false;
    if (!strips) {
      const make = () => {
        // A plain UIWindow: SBFTouchPassThroughWindow lets touches through, so a recogniser on it never fires.
        const C = klass('UIWindow');
        if (!C) return null;
        let w = null;
        try { w = C.alloc().initWithWindowScene_(scene); } catch (_) {}
        if (!w) {
          w = C.alloc().initWithFrame_([0, 0, 1, 1]);
          if (w && scene && has(w, 'setWindowScene:')) w.setWindowScene_(scene);
        }
        if (!w) return null;
        w.setBackgroundColor_(klass('UIColor').clearColor());
        if (has(w, 'setOpaque:')) w.setOpaque_(false);
        w.setWindowLevel_(1100);
        const Pan = klass('UIPanGestureRecognizer'), pan = Pan ? Pan.alloc().initWithTarget_action_(actions, 'vigBackdropPan:') : null;
        if (pan) {
          if (has(pan, 'setMaximumNumberOfTouches:')) pan.setMaximumNumberOfTouches_(1);
          if (has(pan, 'setDelaysTouchesBegan:')) pan.setDelaysTouchesBegan_(false);
          w.addGestureRecognizer_(pan);
        }
        w.setHidden_(true);
        return w;
      };
      const left = make(), right = make();
      if (!left || !right) { note(new Error('edge strips are not available here')); return false; }
      strips = { left, right };
    }
    const w = stripWidth(), top = stripTop(), hgt = Math.max(80, viewH - top - stripBottom());
    strips.left.setFrame_([0, top, w, hgt]);
    strips.right.setFrame_([viewW - w, top, w, hgt]);
    return true;
  }
  function hideWin() {
    if (g) { g = null; hideLayers(); }
    if (win && !win.isHidden()) win.setHidden_(true);
    if (strips) { strips.left.setHidden_(true); strips.right.setHidden_(true); }
  }
  function hideAll() { closePanel(true); hideWin(); stopDriver(); }

  // ---------- apps: a package for any app the user picks ----------
  let appCache = null, appCacheAt = -Infinity;
  // SpringBoard is not sandboxed, so JinSB's folders are within reach. The pref '_documents' is handed only to the
  // tweaks that come with JinSB, so the folder is found by the installed Backdrop package itself.
  const OWN_PACKAGE = 'com.vityaig1.backdrop';
  function containerCandidates() {
    const out = [];
    try { const docs = String(pref('_documents') || ''); if (docs) out.push(docs.replace(/\/Documents$/, '')); } catch (_) {}
    try {
      const fm = klass('NSFileManager').defaultManager(), base = '/var/mobile/Containers/Data/Application';
      for (const u of toList(read(fm, 'contentsOfDirectoryAtPath:error:', base, null))) out.push(base + '/' + String(u));
    } catch (_) {}
    return out;
  }
  function jinsbHome() {
    if (jinsbCache) return jinsbCache;
    let fm = null;
    try { fm = klass('NSFileManager').defaultManager(); } catch (_) {}
    if (!fm) return '';
    for (const c of containerCandidates()) {
      const f = c + '/Library/Application Support/sources/installed/' + OWN_PACKAGE + '.json';
      try { if (read(fm, 'fileExistsAtPath:', f)) { jinsbCache = c; return c; } } catch (_) {}
    }
    return '';
  }
  function installedDir() {
    const c = jinsbHome();
    return c ? c + '/Library/Application Support/sources/installed' : '';
  }
  function jinsbBundle() {
    const c = jinsbHome(); if (!c) return '';
    try {
      const d = klass('NSDictionary').dictionaryWithContentsOfFile_(c + '/.com.apple.mobile_container_manager.metadata.plist');
      const id = d ? textOf(field(d, 'MCMMetadataIdentifier')) : '';
      if (/^[A-Za-z0-9.-]+$/.test(id)) return id;
    } catch (_) {}
    return 'com.34306.jinsb';
  }
  function appId(bundle) { return 'com.vityaig1.backdrop.' + String(bundle).replace(/[^A-Za-z0-9._-]/g, '-'); }
  function appAdded(bundle) {
    const dir = installedDir(); if (!dir) return false;
    try { return !!read(klass('NSFileManager').defaultManager(), 'fileExistsAtPath:', dir + '/' + appId(bundle) + '.json'); } catch (_) { return false; }
  }
  function installedApps() {
    if (inApp()) return [];
    const t = now();
    if (appCache && t - appCacheAt < 30000) return appCache;
    const out = [];
    try {
      const ws = read(klass('LSApplicationWorkspace'), 'defaultWorkspace');
      const all = toList(read(ws, 'allInstalledApplications') || read(ws, 'installedApplications'));
      for (const a of all) {
        const id = String(read(a, 'bundleIdentifier') || '');
        if (!id || id === 'com.apple.springboard' || id === 'com.34306.jinsb') continue;
        out.push({ id, name: String(read(a, 'localizedName') || read(a, 'localizedShortName') || id) });
      }
      out.sort((x, y) => x.name.localeCompare(y.name));
    } catch (_) {}
    appCache = out; appCacheAt = t;
    return out;
  }
  // Like read(), but it throws instead of answering null, so a failed step shows up in the log.
  function send(o, sel, ...args) {
    if (!o) throw new Error('no object for ' + sel);
    const m = o[sel.replace(/:/g, '_')];
    if (typeof m === 'function') return m.apply(o, args);
    if (typeof o.call === 'function') return o.call(sel, ...args);
    throw new Error(sel + ' is not available');
  }
  function step(name, fn) {
    try { fn(); log('Backdrop: ' + name + ' ok'); return true; }
    catch (error) { log('Backdrop: ' + name + ' failed: ' + error); return false; }
  }
  function textOf(v) {
    if (v == null) return '';
    return typeof v === 'object' && has(v, 'description') ? String(v.description()) : String(v);
  }
  // The bridge can hand a dictionary over as a plain JavaScript object. Only a wrapped one has selectors.
  const isPlain = d => !!d && typeof d === 'object' && typeof d.respondsToSelector_ !== 'function';
  const field = (d, k) => !d ? null : isPlain(d) ? d[k] : send(d, 'objectForKey:', k);
  // A null would become a nil inside an NSDictionary on the way back, so nulls are dropped.
  function noNulls(v) {
    if (Array.isArray(v)) return v.filter(x => x != null).map(noNulls);
    if (!v || Object.prototype.toString.call(v) !== '[object Object]' || !isPlain(v)) return v;
    const o = {};
    for (const k of Object.keys(v)) if (v[k] != null) o[k] = noNulls(v[k]);
    return o;
  }
  function readPackage(path) {
    const data = send(klass('NSData'), 'dataWithContentsOfFile:', path);
    if (!data) throw new Error('no file at ' + path);
    const d = send(klass('NSJSONSerialization'), 'JSONObjectWithData:options:error:', data, 1, null);
    if (!d) throw new Error('not valid JSON: ' + path);
    return d;
  }
  // Always rewritten, so a second Inject Backdrop repairs a package left over from a failed one.
  // JinSB takes the file only if 'id' equals the file name and 'script' is a non-empty string.
  function writePackage(dir, bundle, id) {
    let m = null;
    if (!step('package read', () => {
      const own = readPackage(dir + '/' + OWN_PACKAGE + '.json');
      m = isPlain(own) ? noNulls(own) : send(klass('NSMutableDictionary'), 'dictionaryWithDictionary:', own);
      if (isPlain(own)) log('Backdrop: package is a plain object: ' + Object.keys(m).join(', '));
      if (!textOf(field(m, 'script'))) throw new Error('the Backdrop package has no script');
    })) return false;
    const put = (k, v) => { if (isPlain(m)) m[k] = v; else send(m, 'setObject:forKey:', v, k); };
    if (!step('package fields', () => { put('id', id); put('app', bundle); })) return false;
    // Optional fields: none of them may stop the package from being written.
    const optional = [['name', 'Backdrop'], ['version', '1.0'], ['description', 'Edge-swipe back gesture']];
    for (const [k, v] of optional) {
      try { if (!textOf(field(m, k))) put(k, v); }
      catch (error) { log('Backdrop: package field ' + k + ' skipped: ' + error); }
    }
    try { put('installed', now() / 1000); }
    catch (error) { log('Backdrop: package field installed skipped: ' + error); }
    return step('package write ' + id + '.json', () => {
      const path = dir + '/' + id + '.json';
      const out = send(klass('NSJSONSerialization'), 'dataWithJSONObject:options:error:', m, 0, null);
      if (!out) throw new Error('the package cannot be serialised');
      if (!send(out, 'writeToFile:atomically:', path, true)) throw new Error('writeToFile returned false');
      const back = readPackage(path);
      if (textOf(field(back, 'id')) !== id) throw new Error('the saved id does not match');
      if (textOf(field(back, 'app')) !== bundle) throw new Error('the saved app does not match');
      if (!textOf(field(back, 'script'))) throw new Error('the saved script is empty');
    });
  }
  // The switch is NSUserDefaults of JinSB's domain, key 'tweak.<identifier>'.
  function enableInJinSB(id) {
    const home = jinsbHome();
    if (!home) { log('Backdrop: switch failed: no JinSB folder'); return false; }
    const bundle = jinsbBundle(), key = 'tweak.' + id;
    const path = home + '/Library/Preferences/' + bundle + '.plist';
    log('Backdrop: switch ' + key + ' in domain ' + bundle);
    const set = d => {
      if (!d) throw new Error('no NSUserDefaults');
      send(d, 'setBool:forKey:', true, key);
      send(d, 'synchronize');
    };
    // SpringBoard's plain suite can land in /var/mobile/Library/Preferences, which a sandboxed app
    // does not read, so the domain is also opened with JinSB's container.
    const inContainer = step('switch via container defaults', () => {
      const raw = send(klass('NSUserDefaults'), 'alloc');
      if (!has(raw, '_initWithSuiteName:container:')) throw new Error('_initWithSuiteName:container: is not available');
      set(send(raw, '_initWithSuiteName:container:', bundle, send(klass('NSURL'), 'fileURLWithPath:', home)));
    });
    const inSuite = step('switch via suite defaults', () => {
      set(send(send(klass('NSUserDefaults'), 'alloc'), 'initWithSuiteName:', bundle));
    });
    // cfprefsd saves with a delay; the file in JinSB's container shows where the key really went.
    after(1.5, () => step('switch check', () => {
      const d = send(klass('NSDictionary'), 'dictionaryWithContentsOfFile:', path);
      log('Backdrop: switch is in JinSB plist: ' + (/^(1|true|yes)$/i.test(textOf(field(d, key))) ? 'yes' : 'no'));
    }));
    return inContainer || inSuite;
  }
  function notifySources() {
    return step('SourcesChanged posted', () => {
      send(send(klass('NSNotificationCenter'), 'defaultCenter'), 'postNotificationName:object:', 'SourcesChanged', null);
    });
  }
  function addAppFor(bundle) {
    const dir = installedDir(); if (!dir) { log('Backdrop: JinSB folder is not available (no container has the installed package)'); return false; }
    log('Backdrop: inject into ' + bundle + ', folder ' + dir);
    const id = appId(bundle);
    if (!writePackage(dir, bundle, id)) return false;
    let on = false;
    try { on = enableInJinSB(id); } catch (error) { log('Backdrop: switch failed: ' + error); }
    notifySources();
    log('Backdrop: added to ' + bundle + (on ? ' (on)' : ' (switch it on in JinSB Apps)'));
    return true;
  }

  // ---------- settings screen ----------
  const ACTION = 'vigBackdropAction:';
  function setupActions() {
    if (actions || typeof newClass !== 'function') return;
    try {
      const C = newClass('VIGBackdropActions', 'NSObject', {
        [ACTION]: ['v@:@', (self, orig, sender) => after(0.001, () => safe(() => dispatch(sender)))],
        'vigBackdropPan:': ['v@:@', (self, orig, sender) => safe(() => onPan(sender))],
        'vigBackdropSheetPan:': ['v@:@', (self, orig, sender) => safe(() => onSheetPan(sender))]
      });
      actions = C.alloc().init();
    } catch (error) { note(error); }
  }
  function dispatch(sender) {
    if (!panel || !sender) return;
    const tag = Number(sender.tag());
    const item = panel.actions.find(x => x.tag === tag && same(x.b, sender));
    if (item) safe(item.fn);
  }
  function register(btn, fn) {
    const tag = ++tagSeq; btn.setTag_(tag);
    if (panel) panel.actions.push({ tag, b: btn, fn });
    if (actions) btn.addTarget_action_forControlEvents_(actions, ACTION, 64);
    return btn;
  }
  function round(v, radius) {
    const l = read(v, 'layer'); if (!l) return v;
    if (has(l, 'setCornerRadius:')) l.setCornerRadius_(radius);
    if (has(l, 'setCornerCurve:')) l.setCornerCurve_('continuous');
    return v;
  }
  function font(size, weight) { return klass('UIFont').systemFontOfSize_weight_(size, weight || 0); }
  function text(parent, str, frame, size, weight, color, align) {
    const l = klass('UILabel').alloc().initWithFrame_(frame);
    l.setFont_(font(size, weight)); l.setText_(str); l.setTextColor_(rgba(color, 1));
    if (align !== undefined && has(l, 'setTextAlignment:')) l.setTextAlignment_(align);
    l.setUserInteractionEnabled_(false);
    parent.addSubview_(l);
    return l;
  }
  function card(parent, frame, pal, radius) {
    const v = klass('UIView').alloc().initWithFrame_(frame);
    v.setBackgroundColor_(rgba(pal.surface, 1)); round(v, radius === undefined ? 30 : radius);
    parent.addSubview_(v);
    return v;
  }
  function pill(parent, frame, title, bg, fg, fn) {
    const b = klass('UIButton').buttonWithType_(1);
    b.setFrame_(frame); b.setTitle_forState_(title, 0); b.setTitleColor_forState_(rgba(fg, 1), 0);
    const tl = read(b, 'titleLabel'); if (tl) read(tl, 'setFont:', font(15, 0.3));
    b.setBackgroundColor_(rgba(bg, 1)); round(b, frame[3] / 2);
    parent.addSubview_(b);
    register(b, fn);
    return b;
  }
  function toggle(parent, frame, value, pal, fn) {
    const btn = klass('UIButton').buttonWithType_(0);
    btn.setFrame_(frame);
    btn.setBackgroundColor_(rgba(value ? pal.accent : pal.off, 1)); round(btn, frame[3] / 2);
    const size = frame[3] - 8, lo = 4, hi = frame[2] - size - 4;
    const knob = klass('UIView').alloc().initWithFrame_([value ? hi : lo, 4, size, size]);
    knob.setBackgroundColor_(rgba(value ? pal.onAccent : pal.offKnob, 1)); round(knob, size / 2);
    knob.setUserInteractionEnabled_(false);
    btn.addSubview_(knob);
    let on = value;
    parent.addSubview_(btn);
    register(btn, () => {
      on = !on;
      const a = on ? lo : hi, b = on ? hi : lo;
      const t0 = on ? pal.off : pal.accent, t1 = on ? pal.accent : pal.off;
      const k0 = on ? pal.offKnob : pal.onAccent, k1 = on ? pal.onAccent : pal.offKnob;
      tween(200, e => {
        knob.setFrame_([clamp(mix(a, b, e), lo, hi), 4, size, size]);
        btn.setBackgroundColor_(rgba(mixC(t0, t1, e), 1)); knob.setBackgroundColor_(rgba(mixC(k0, k1, e), 1));
      }, easeBack);
      fn(on);
    });
    return btn;
  }
  function segment(parent, frame, items, current, pal, fn) {
    const box = klass('UIView').alloc().initWithFrame_(frame);
    box.setBackgroundColor_(rgba(pal.surface2, 1)); round(box, frame[3] / 2);
    parent.addSubview_(box);
    let cur = current;
    const inset = 3, w = (frame[2] - inset * 2) / items.length, h = frame[3] - inset * 2, buttons = [];
    const paint = animate => {
      buttons.forEach((x, j) => {
        const on = items[j] === cur;
        x.setBackgroundColor_(rgba(on ? pal.accent : pal.surface2, on ? 1 : 0));
        x.setTitleColor_forState_(rgba(on ? pal.onAccent : pal.onVar, 1), 0);
      });
      if (animate) {
        const sel = buttons[items.indexOf(cur)];
        tween(180, e => safe(() => { const sc = 1 + 0.07 * (1 - e); sel.setTransform_([sc, 0, 0, sc, 0, 0]); }), easeOut);
      }
    };
    items.forEach((name, i) => {
      const b = klass('UIButton').buttonWithType_(1);
      b.setFrame_([inset + i * w, inset, w, h]);
      b.setTitle_forState_(name, 0);
      const tl = read(b, 'titleLabel'); if (tl) read(tl, 'setFont:', font(15, 0.3));
      round(b, h / 2);
      box.addSubview_(b); buttons.push(b);
      register(b, () => { if (cur === name) return; cur = name; paint(true); fn(name); });
    });
    paint(false);
    return box;
  }
  function slider(parent, frame, value, pal, fn) {
    const s = klass('UISlider').alloc().initWithFrame_(frame);
    s.setMinimumValue_(20); s.setMaximumValue_(100); s.setValue_(value); s.setContinuous_(true);
    s.setMinimumTrackTintColor_(rgba(pal.accent, 1)); s.setMaximumTrackTintColor_(rgba(pal.track, 1));
    if (has(s, 'setThumbTintColor:')) s.setThumbTintColor_(rgba(pal.accent, 1));
    parent.addSubview_(s);
    let last = value;
    register(s, () => {
      const v = clamp(Math.round(Number(s.value()) / 5) * 5, 20, 100);
      if (v !== last) { last = v; fn(v); }
    });
    return s;
  }
  function openPanel() {
    if (panel) return;
    const h = home();
    if (!h) { log('Backdrop: open the Home Screen to change Backdrop settings'); return; }
    if (h.controller && h.controller.presentedViewController && h.controller.presentedViewController()) return;
    const ctl = klass('UIViewController').alloc().init();
    if (!ctl) return;
    setupActions();
    ctl.setModalPresentationStyle_(0);
    if (has(ctl, 'setModalInPresentation:')) ctl.setModalInPresentation_(true);
    const view = ctl.view();
    view.setFrame_([0, 0, viewW, viewH]);
    panel = { ctl, view, actions: [], scroll: null };
    h.controller.presentViewController_animated_completion_(ctl, true, null);
    after(0.03, () => safe(() => { if (panel && panel.ctl === ctl) renderPanel(true); }));
    hideWin();
  }
  function closePanel(instant) {
    const P = panel; if (!P) return;
    panel = null; preview = null;
    if (P.mode === 'apply') { closeSheet(P, instant === true); return; }
    safe(() => { if (P.ctl.presentingViewController()) P.ctl.dismissViewControllerAnimated_completion_(true, null); });
    after(0.15, () => safe(probe));
  }
  function renderPanel(entrance) {
    const P = panel; if (!P) return;
    const st = settings(), pal = THEME[st.theme], W = viewW, H = viewH, M = 16, cw = W - M * 2;
    if (P.scroll) safe(() => P.scroll.removeFromSuperview());
    preview = null;
    P.actions = [];
    P.view.setBackgroundColor_(rgba(pal.bg, 1));
    const scroll = klass('UIScrollView').alloc().initWithFrame_([0, 0, W, H]);
    scroll.setShowsVerticalScrollIndicator_(false);
    scroll.setBackgroundColor_(rgba(pal.bg, 1));
    P.view.addSubview_(scroll); P.scroll = scroll;
    const top = safeTop + 8;
    text(scroll, 'Backdrop', [M + 6, top, W - 130, 40], 32, 0.4, pal.on);
    text(scroll, 'Material 3 Expressive \u00b7 by VityaIG1', [M + 6, top + 42, W - 150, 20], 14, 0, pal.onVar);
    pill(scroll, [W - M - 78, top + 12, 78, 40], 'Done', pal.accent, pal.onAccent, closePanel);
    let y = top + 86;
    // Gesture card
    const c1 = card(scroll, [M, y, cw, 320], pal);
    text(c1, 'Gesture', [22, 16, cw - 44, 26], 20, 0.3, pal.on);
    text(c1, 'Back gesture', [22, 62, cw - 110, 24], 16, 0.3, pal.on);
    toggle(c1, [cw - 22 - 56, 56, 56, 34], st.enabled, pal, v => { setPref('enabled', v); if (config) config.enabled = v; });
    text(c1, 'Sensitivity', [22, 108, 160, 24], 16, 0.3, pal.on);
    const val = text(c1, Math.round(st.sensitivity) + '%', [cw - 22 - 90, 108, 90, 24], 15, 0.3, pal.accent, 1);
    slider(c1, [18, 136, cw - 36, 38], st.sensitivity, pal, v => { val.setText_(v + '%'); setPref('sensitivity', v); if (config) config.sensitivity = v; });
    text(c1, 'Active edge', [22, 184, 200, 24], 16, 0.3, pal.on);
    segment(c1, [22, 212, cw - 44, 46], ['Both', 'Left', 'Right'], st.side, pal, v => { setPref('side', v); if (config) config.side = v; });
    text(c1, 'Cookie animation', [22, 278, cw - 110, 24], 16, 0.3, pal.on);
    toggle(c1, [cw - 22 - 56, 272, 56, 34], st.animation, pal, v => { setPref('animation', v); if (config) config.animation = v; });
    y += 320 + 14;
    // Look card
    const c2 = card(scroll, [M, y, cw, 156], pal);
    text(c2, 'Appearance', [22, 16, cw - 44, 26], 20, 0.3, pal.on);
    text(c2, 'Theme', [22, 58, 120, 24], 16, 0.3, pal.on);
    segment(c2, [22, 90, cw - 44, 48], ['Dark', 'Light'], st.theme, pal, v => switchTheme(v));
    y += 156 + 14;
    // Preview card
    const c3 = card(scroll, [M, y, cw, 200], pal);
    text(c3, 'Preview', [22, 16, cw - 44, 26], 20, 0.3, pal.on);
    const cf = [18, 52, cw - 36, 98];
    const canvas = klass('UIView').alloc().initWithFrame_(cf);
    canvas.setBackgroundColor_(rgba(pal.surface2, 1)); round(canvas, 24); canvas.setClipsToBounds_(true);
    c3.addSubview_(canvas);
    text(c3, 'Swipe in from an edge to go back', [22, 160, cw - 44, 22], 13, 0, pal.onVar);
    const L = makeLayers(canvas);
    if (L) {
      preview = { layers: L, w: cf[2], h: cf[3], t0: now() };
      startDriver();
    }
    y += 200 + 10;
    text(scroll, 'Long-press an app on the Home Screen and tap Inject Backdrop to add the gesture to it.', [M + 6, y, cw - 12, 56], 13, 0, pal.onVar);
    scroll.setContentSize_([W, Math.max(H, y + 62)]);
    if (entrance) {
      scroll.setAlpha_(0);
      tween(280, e => { scroll.setAlpha_(e); scroll.setFrame_([0, mix(26, 0, e), W, H]); }, easeOut);
    }
  }
  function switchTheme(next) {
    const P = panel; if (!P || settings().theme === next) return;
    let snap = null;
    try { if (has(P.view, 'snapshotViewAfterScreenUpdates:')) snap = P.view.snapshotViewAfterScreenUpdates_(true); } catch (_) {}
    setPref('theme', next); if (config) config.theme = next;
    renderPanel(false);
    if (snap) {
      P.view.addSubview_(snap);
      tween(280, e => snap.setAlpha_(1 - e), easeInOut, () => safe(() => snap.removeFromSuperview()));
    }
  }
  function previewStep(t) {
    const P = preview; if (!P) return;
    const u = ((t - P.t0) % 3000) / 3000, cw = P.w, ch = P.h, R = 26, cy = ch / 2;
    let alpha = 0, p = 0, grow = 1, ringO = 0, cx = 30 + R * 0.5;
    if (u < 0.1) { alpha = easeOut(u / 0.1); }
    else if (u < 0.58) {
      const q = (u - 0.1) / 0.48;
      alpha = 1; cx = mix(30 + R * 0.5, 30 + cw * 0.62, easeInOut(q)); p = clamp(q * 1.1, 0, 1.08); ringO = clamp((p - 0.9) / 0.1, 0, 1);
    } else if (u < 0.72) {
      const q = (u - 0.58) / 0.14;
      alpha = 1 - easeOut(q); cx = 30 + cw * 0.62; p = 1.1; ringO = 1 - q; grow = 1 + 0.2 * wave(q);
    } else { for (const key of ['ring', 'drop', 'arrow']) safe(() => P.layers[key].setHidden_(true)); if (P.layers.lobes) for (const v of P.layers.lobes) safe(() => v.setHidden_(true)); return; }
    const pn = Math.min(1, p), sp = 0.45, r = R * (0.55 + 0.45 * easeOut(Math.min(1, u / 0.1))) * (0.86 + 0.18 * Math.min(1.2, p)) * grow;
    const D = Math.max(r * 1.02, Math.min(cx - r * 0.12, r * (2.6 + 0.9 * sp + 0.7 * pn)));
    paint({
      layers: P.layers, cx, cy, r, D, dir: 1, alpha, ring: ringO,
      half: r * clamp(0.42 + 0.16 * pn + 0.12 * sp, 0.42, 0.82), wing: r * (0.3 + 0.12 * pn), lw: Math.max(2.5, r * (0.17 + 0.05 * pn))
    });
  }

  // ---------- Inject Backdrop from the Home Screen ----------
  const SHORTCUT = 'com.vityaig1.backdrop.apply';
  let hookedShortcuts = false, hookLogged = false, hookTries = 0;
  const said = Object.create(null);
  function logOnce(what) { if (said[what]) return; said[what] = true; log('Backdrop: ' + what); }

  function typeOf(item) { try { return item && has(item, 'type') ? String(item.type() || '') : ''; } catch (_) { return ''; } }
  function shortcutItem() {
    const I = klass('SBSApplicationShortcutItem');
    if (!I) { logOnce('no SBSApplicationShortcutItem'); return null; }
    let item = null;
    try { item = I.alloc().init(); } catch (error) { note(error); }
    if (!item) { logOnce('SBSApplicationShortcutItem will not init'); return null; }
    try { item.setType_(SHORTCUT); } catch (error) { note(error); }
    try { item.setLocalizedTitle_('Inject Backdrop'); } catch (error) { note(error); }
    // A system symbol is what the Home Screen menu shows best; the PNG arrow stays as a fallback.
    const Sys = klass('SBSApplicationShortcutSystemIcon');
    let icon = null;
    if (Sys) { try { icon = Sys.alloc().initWithSystemImageName_('arrow.uturn.backward'); } catch (error) { note(error); } }
    if (!icon) icon = shortcutIcon();
    if (icon) { try { item.setIcon_(icon); } catch (error) { note(error); } }
    return item;
  }
  // A tiny white arrow, base64: SBSApplicationShortcutCustomImageIcon takes exactly this.
  const ARROW_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAHgAAAB4CAYAAAA5ZDbSAAABV0lEQVR42u3dSXYCMRBEQUn3v7M4ACumbpQZsfYGf8rwSgaNAQAAAAAAAAAAAAAAAD8xUx/Y3ns/Pdg5p8CBYZtDr7a4r/ycwAfGbYu8BgKnTW/TFK/WuCZYXIHFFVhcge+L27DwWCZX4Mi4LevKJe5w2OA11wSLK7C4AoubH1jc4MDiBgcWNziwuMGBxQ0OLG5wYHGDA4s7cnfRjvyufbJOYbNDL3FH9Kp2iZsd2ScbvIs2vSdPsQk2wQiMwAQGtka8//dngk2wKT55XblOXaKLW3CadPIT56rv8ZrOg70G//WfIOvQP30XLXLBokPkgk2WyAWrSpELdtEiFxw2iFxwmiRywXGhyAXnwSIXHPiLXHJng+/JCj/w/3YQdzaILHDKp+8E9sZLYJMssMgCiyywyJ3/+P5uZHc2IPCpU+zOhuDI7mwYbgAHAAAAAAAAAAAAAADgUw/Dcdx+iIrgKwAAAABJRU5ErkJggg==';
  function shortcutIcon() {
    const Img = klass('SBSApplicationShortcutCustomImageIcon'); if (!Img) return null;
    let data = null;
    try { data = klass('NSData').dataWithBase64EncodedString_options_(ARROW_PNG, 0); } catch (_) {}
    if (!data) return null;
    try { return Img.alloc().initWithImagePNGData_(data); } catch (_) { return null; }
  }
  function appBundleOf(iconView) {
    if (!iconView) return '';
    try {
      if (has(iconView, 'applicationBundleIdentifierForShortcuts')) {
        const quick = String(read(iconView, 'applicationBundleIdentifierForShortcuts') || '');
        if (quick && /^[A-Za-z0-9.-]+$/.test(quick)) return quick;
      }
    } catch (_) {}
    try {
      const icon = read(iconView, 'icon');
      const app = icon ? read(icon, 'application') : null;
      const id = app ? String(read(app, 'bundleIdentifier') || '') : '';
      if (id) return id;
      for (const sel of ['applicationBundleID', 'bundleIdentifier', 'iconIdentifier']) {
        const v = icon ? read(icon, sel) : null;
        if (v && typeof v === 'string' && /^[A-Za-z0-9.-]+$/.test(v)) return v;
      }
    } catch (_) {}
    return '';
  }
  let menuAsks = 0;
  function withApply(base, iconView) {
    if (!config || !config.enabled || inApp()) return base;
    const items = toList(base), bundle = appBundleOf(iconView);
    if (menuAsks < 3) { menuAsks++; log('Backdrop: menu for ' + (bundle || 'an icon') + ', ' + items.length + ' item(s)'); }
    if (!bundle) return base;
    for (const it of items) if (typeOf(it) === SHORTCUT) return base;
    const item = shortcutItem(); if (!item) return base;
    // A script array goes back to SpringBoard as an NSArray; a real one takes the new item itself.
    if (Array.isArray(items)) return items.concat([item]);
    try { if (has(base, 'arrayByAddingObject:')) return base.arrayByAddingObject_(item); } catch (error) { note(error); }
    try { const arr = klass('NSMutableArray').arrayWithArray_(base); arr.addObject_(item); return arr; } catch (error) { note(error); }
    return base;
  }
  function activateApply(item, iconView) {
    if (typeOf(item) !== SHORTCUT) return false;
    const bundle = appBundleOf(iconView);
    after(0.05, () => safe(() => applyForApp(bundle)));
    return true;
  }
  function applyForApp(bundle) {
    if (!bundle) { log('Backdrop: Inject Backdrop works on an app icon'); return; }
    safe(() => addAppFor(bundle));
    const info = safe(() => installedApps().find(a => a.id === bundle));
    const name = info ? info.name : bundle;
    after(0.45, () => safe(() => showApplyDialog(name, bundle)));
  }
  function hookShortcuts() {
    if (hookedShortcuts || inApp()) return;
    const P = 'SBHIconViewApplicationShortcutsContextMenuProvider';
    const have = !!klass(P);
    let done = 0; const failed = [];
    const tryHook = (clsName, sel, fn) => {
      try {
        if (hook(clsName, sel, fn)) { done++; return true; }
        failed.push(sel);
      } catch (error) { note(error); failed.push(sel); }
      return false;
    };
    tryHook('SBHomeScreenController', 'iconManager:applicationShortcutItemsForIconView:', (self, orig, manager, iconView) => {
      const base = orig(manager, iconView);
      try { return withApply(base, iconView); } catch (error) { note(error); return base; }
    });
    tryHook('SBHomeScreenController', 'iconManager:shouldActivateApplicationShortcutItem:atIndex:forIconView:', (self, orig, manager, item, index, iconView) => {
      try { if (activateApply(item, iconView)) return 0; } catch (error) { note(error); }
      return orig(manager, item, index, iconView);
    });
    if (have) {
      tryHook(P, 'effectiveApplicationShortcutItemsForIconView:', (self, orig, iconView) => {
        const base = orig(iconView);
        try { return withApply(base, iconView); } catch (error) { note(error); return base; }
      });
      tryHook(P, 'shouldActivateApplicationShortcutItem:atIndex:forIconView:', (self, orig, item, index, iconView) => {
        try { if (activateApply(item, iconView)) return false; } catch (error) { note(error); }
        return orig(item, index, iconView);
      });
      tryHook('+' + P, 'activateShortcut:withBundleIdentifier:forIconView:', (self, orig, item, bundleID, iconView) => {
        try { if (activateApply(item, iconView)) return; } catch (error) { note(error); }
        return orig(item, bundleID, iconView);
      });
    }
    tryHook('SBIconView', 'applicationShortcutItems', (self, orig) => {
      const base = orig();
      try { return withApply(base, self); } catch (error) { note(error); return base; }
    });
    hookTries++;
    if (done) {
      hookedShortcuts = true;
      log('Backdrop: Inject Backdrop is in the app menu (' + done + '/6) - home screen ' +
        (klass('SBHomeScreenController') ? 'yes' : 'no') + ', provider ' + (have ? 'yes' : 'no') +
        ', system icon ' + !!klass('SBSApplicationShortcutSystemIcon'));
    } else if (!hookLogged) {
      hookLogged = true;
      log('Backdrop: menu hook did not install, provider ' + (have ? 'found' : 'missing') + (failed.length ? ': ' + failed.join(', ') : ''));
    }
  }
  function para(parent, str, frame, size, color) {
    const l = klass('UILabel').alloc().initWithFrame_(frame);
    l.setFont_(font(size, 0)); l.setText_(str); l.setTextColor_(rgba(color, 1));
    if (has(l, 'setNumberOfLines:')) l.setNumberOfLines_(0);
    if (has(l, 'setLineBreakMode:')) l.setLineBreakMode_(0);
    l.setUserInteractionEnabled_(false);
    parent.addSubview_(l);
    return l;
  }
  // A bottom card in its own window (level 1999). The window covers the screen, so no touch reaches the icons.
  // UISheetPresentationController is not used: a detent with the content's height needs a block.
  const spring = t => t >= 1 ? 1 : 1 - Math.exp(-6.5 * t) * Math.cos(8 * t);
  function ensureSheetWindow(scene) {
    if (sheetWin) {
      if (has(sheetWin, 'setWindowScene:')) sheetWin.setWindowScene_(scene);
      return true;
    }
    const w = klass('UIWindow').alloc().initWithWindowScene_(scene);
    const page = klass('UIViewController').alloc().init();
    if (!w || !page) return false;
    w.setBackgroundColor_(klass('UIColor').clearColor());
    if (has(w, 'setOpaque:')) w.setOpaque_(false);
    w.setWindowLevel_(1999);
    w.setRootViewController_(page);
    w.setHidden_(true);
    sheetWin = w; sheetRoot = page.view();
    return !!sheetRoot;
  }
  function showApplyDialog(name, bundle) {
    if (panel) closePanel(true);
    const h = home();
    if (!h) { log('Backdrop: open the Home Screen to see the Inject steps'); return; }
    setupActions();
    const screen = read(h.scene, 'screen'), b = read(screen, 'bounds');
    if (Array.isArray(b) && b.length >= 4) { viewW = Number(b[2]) || viewW; viewH = Number(b[3]) || viewH; }
    if (!viewW || !viewH || !ensureSheetWindow(h.scene)) { log('Backdrop: the Inject card window is not available'); return; }
    sheetWin.setFrame_([0, 0, viewW, viewH]);
    sheetRoot.setFrame_([0, 0, viewW, viewH]);
    panel = { actions: [], mode: 'apply' };
    try { renderApply(name, bundle); }
    catch (error) { note(error); closePanel(true); return; }
    sheetWin.setHidden_(false);
    hideWin();
    log('Backdrop: Inject card shown');
  }
  function renderApply(name, bundle) {
    const P = panel;
    const pal = THEME[settings().theme], W = viewW, H = viewH;
    const M = 20, cw = W - M * 2;
    const bottom = Math.max(16, safeBottom), full = 450 + bottom;
    const height = Math.min(full, H - Math.max(safeTop, 47) - 10);
    const V = klass('UIView');
    const box = V.alloc().initWithFrame_([0, 0, W, H]);
    sheetRoot.addSubview_(box); P.box = box;
    const dim = V.alloc().initWithFrame_([0, 0, W, H]);
    dim.setBackgroundColor_(rgba([0, 0, 0], 1)); dim.setAlpha_(0);
    box.addSubview_(dim); P.dim = dim;
    const outside = klass('UIButton').buttonWithType_(0);
    outside.setFrame_([0, 0, W, H]);
    box.addSubview_(outside); register(outside, closePanel);
    // The card reaches below the screen: only its top corners show, and the spring never opens a gap.
    const sheet = V.alloc().initWithFrame_([0, H, W, height + 60]);
    sheet.setBackgroundColor_(rgba(pal.bg, 1)); round(sheet, 28); sheet.setClipsToBounds_(true);
    box.addSubview_(sheet);
    P.sheet = sheet; P.y = H; P.top = H - height; P.height = height;
    let body = sheet;
    if (height < full) {
      // A short screen: the content scrolls under the grabber.
      body = klass('UIScrollView').alloc().initWithFrame_([0, 20, W, height - 20]);
      body.setContentSize_([W, full - 20]);
      sheet.addSubview_(body);
    }
    const o = body === sheet ? 0 : -20;
    const grab = V.alloc().initWithFrame_([(W - 36) / 2, 10, 36, 5]);
    grab.setBackgroundColor_(rgba(pal.track, 1)); round(grab, 2.5);
    sheet.addSubview_(grab);
    text(body, 'Inject Backdrop', [M, o + 28, cw, 34], 26, 0.35, pal.on);
    text(body, name, [M, o + 64, cw, 20], 13, 0, pal.onVar);
    const listed = appAdded(bundle);
    para(body, (listed ? 'Backdrop is now listed for ' + name + '. It starts working inside the app after you Inject it in JinSB:'
      : 'JinSB was not found on this device, so the package could not be added. Add the source to JinSB first:'),
      [M, o + 92, cw, 60], 13.5, pal.onVar);
    para(body, '1. Open JinSB and go to the Apps tab.\n2. Find ' + name + ' and turn the Backdrop switch on.\n3. Tap Inject.',
      [M, o + 160, cw, 98], 15, pal.on);
    const info = V.alloc().initWithFrame_([M - 4, o + 270, cw + 8, 96]);
    info.setBackgroundColor_(rgba(pal.surface2, 1)); round(info, 20);
    body.addSubview_(info);
    para(info, 'The gesture stays in the app until it is closed. After a respring, tap Inject again. Until then Backdrop keeps working on the Home Screen.',
      [14, 8, cw - 20, 80], 13, pal.onVar);
    pill(body, [M - 4, o + 384, cw + 8, 50], "Alright I'll do it!", pal.accent, pal.onAccent, closePanel);
    const Pan = klass('UIPanGestureRecognizer');
    const pan = Pan && actions ? Pan.alloc().initWithTarget_action_(actions, 'vigBackdropSheetPan:') : null;
    if (pan) sheet.addGestureRecognizer_(pan);
    tween(460, e => {
      if (panel !== P || P.dragged) return;
      moveSheet(P, mix(H, P.top, e));
    }, spring);
    tween(240, e => { if (panel === P && !P.dragged) dim.setAlpha_(0.45 * e); }, easeOut);
  }
  function moveSheet(P, y) {
    P.y = y;
    P.sheet.setFrame_([0, y, viewW, P.height + 60]);
  }
  function onSheetPan(sender) {
    const P = panel; if (!P || P.mode !== 'apply' || !sender) return;
    const st = Number(read(sender, 'state'));
    const tr = read(sender, 'translationInView:', sheetRoot);
    const dy = Array.isArray(tr) ? Number(tr[1]) || 0 : 0;
    if (st === 1 || st === 2) {
      P.dragged = true;
      const d = Math.max(0, dy);
      moveSheet(P, P.top + d);
      P.dim.setAlpha_(0.45 * (1 - clamp(d / P.height, 0, 1)));
    } else if (st >= 3) {
      const vel = read(sender, 'velocityInView:', sheetRoot);
      const vy = Array.isArray(vel) ? Number(vel[1]) || 0 : 0;
      if (st === 3 && (dy > 110 || (dy > 20 && vy > 700))) { closePanel(); return; }
      const from = P.y, alpha = Number(P.dim.alpha());
      tween(320, e => { if (panel !== P) return; moveSheet(P, mix(from, P.top, e)); P.dim.setAlpha_(mix(alpha, 0.45, clamp(e, 0, 1))); }, spring);
    }
  }
  function closeSheet(P, instant) {
    let gone = false;
    const finish = () => {
      if (gone) return; gone = true;
      safe(() => P.box.removeFromSuperview());
      // A newer card may already use the window.
      if (!panel || panel.mode !== 'apply') safe(() => sheetWin.setHidden_(true));
      safe(probe);
    };
    if (instant || !P.sheet) { finish(); return; }
    const from = P.y, alpha = Number(P.dim.alpha());
    tween(220, e => { moveSheet(P, mix(from, viewH, e)); P.dim.setAlpha_(alpha * (1 - e)); }, easeInOut, finish);
    after(0.5, () => safe(finish));
  }

  // ---------- start ----------
  function onSettings() {
    config = settings();
    if (!switched || !config.enabled) { hideAll(); return; }
    probe();
  }
  function start() {
    if (!storePath) loadLocal();
    setupActions();
    hookShortcuts();
    config = settings();
    if (!stopProbe) stopProbe = every(0.5, () => safe(probe));
    safe(probe);
  }
  onPrefs(() => safe(onSettings));
  onSwitch(value => safe(() => { switched = !!value; if (switched) start(); else hideAll(); }));
  safe(start);
})();
