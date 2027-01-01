// AppResolution 1.0 — optional UIKit viewport, running in the target app only.
// Leave the window, window scene, screen and renderer untouched.
(() => {
  const TARGET = "ph.telegra.Telegraph";
  if (String(cls("NSBundle").mainBundle().bundleIdentifier()) !== TARGET) return;

  const VERSION = "1.0";
  const rect = value => Array.isArray(value) && value.length === 4 && value.every(Number.isFinite) && value[2] > 0 && value[3] > 0;
  const near = (a, b, tolerance = 0.51) => Array.isArray(a) && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < tolerance);
  const same = (a, b) => !!a && !!b && !!a.isEqual_(b);
  let enabled = true, saved = null, lastStatus = "";

  function status(value) {
    if (value === lastStatus) return;
    lastStatus = value;
    log("AppResolution:", value);
  }
  function parse(raw) {
    const m = /^(\d{2,5})\s*[xX:\u00d7]\s*(\d{2,5})$/.exec(raw);
    if (!m) return null;
    const w = Number(m[1]), h = Number(m[2]);
    return Math.min(w, h) >= 100 && Math.max(w, h) <= 8192 ? [w, h] : null;
  }
  function geometry(bounds, size, scale) {
    const [x, y, w, h] = bounds;
    const fit = Math.min(1, w * scale / size[0], h * scale / size[1]);
    const vw = Math.floor(size[0] * fit + 1e-7) / scale;
    const vh = Math.floor(size[1] * fit + 1e-7) / scale;
    return [x + Math.round((w - vw) * scale / 2) / scale, y + Math.round((h - vh) * scale / 2) / scale, vw, vh];
  }
  function restore() {
    if (!saved) return;
    const old = saved;
    saved = null;
    const parent = old.view.superview();
    if (same(parent, old.parent) && near(old.view.frame(), old.applied)) {
      const bounds = parent.bounds();
      old.view.setFrame_(rect(bounds) ? bounds : old.original);
    }
    if (!old.clips && old.view.clipsToBounds()) old.view.setClipsToBounds_(false);
  }
  function keyWindow(app) {
    const connected = app.connectedScenes();
    const scenes = Array.isArray(connected) ? connected : connected && connected.allObjects();
    if (!Array.isArray(scenes)) return null;
    const WindowScene = cls("UIWindowScene");
    if (!WindowScene) return null;
    for (const scene of scenes) {
      if (!scene.isKindOfClass_(WindowScene) || Number(scene.activationState()) !== 0) continue;
      const win = scene.keyWindow();
      if (win && Number(win.windowLevel()) === 0 && !win.isHidden()) return { scene, win };
    }
    return null;
  }
  function update() {
    const raw = String(pref("viewport") || "").trim();
    const size = parse(raw);
    if (!enabled || !size) {
      restore();
      status(enabled && raw ? "invalid Viewport; using full size" : "viewport off");
      return;
    }
    const app = cls("UIApplication").sharedApplication();
    if (!app || Number(app.applicationState()) !== 0) return;
    const active = keyWindow(app);
    if (!active) return;
    const root = active.win.rootViewController();
    if (!root || root.presentedViewController()) return;
    const view = root.viewIfLoaded();
    if (!view) return;
    const parent = view.superview();
    if (!parent) return;
    if (saved && (!same(saved.view, view) || !same(saved.parent, parent))) restore();
    const bounds = parent.bounds(), frame = view.frame(), transform = view.transform();
    if (!rect(bounds) || !rect(frame) || !near(transform, [1, 0, 0, 1, 0, 0], 1e-6)) return;
    if (!near(frame, bounds) && (!saved || !near(frame, saved.applied))) {
      // Respect a root view the app itself positions (such as a transition or a custom layout).
      if (saved) restore();
      status("root layout not eligible for resizing");
      return;
    }
    const screen = active.scene.screen();
    const scale = screen ? Number(screen.scale()) : 0;
    if (!Number.isFinite(scale) || scale < 1) return;
    const target = geometry(bounds, size, scale);
    if (!rect(target)) return;
    if (near(target, bounds)) {
      restore();
      status("viewport fits the full view");
      return;
    }
    if (!saved) saved = { view, parent, original: frame, clips: !!view.clipsToBounds(), applied: target };
    if (!view.clipsToBounds()) view.setClipsToBounds_(true);
    saved.applied = target;
    if (!near(frame, target)) view.setFrame_(target);
    if (near(view.frame(), target)) status(`${size.join("x")} viewport at ${target.join(",")} pt`);
    else status("app kept its own layout");
  }
  let failed = false;
  function tick() {
    if (failed) return;
    try { update(); }
    catch (e) {
      failed = true;
      try { restore(); } catch (_) {}
      status(`viewport stopped: ${String(e)}`);
    }
  }
  onPrefs(tick);
  onSwitch(value => { enabled = !!value; tick(); });
  every(0.75, tick);
  log("AppResolution", VERSION, "UIKit viewport ready", TARGET);
  tick();
})();
