// AppResolution 1.0 — optional UIKit viewport, running in the target app only.
// Leave the window, window scene, screen and renderer untouched.
(() => {
  const TARGET = "ph.telegra.Telegraph";
  const actual = String(cls("NSBundle").mainBundle().bundleIdentifier() || "unknown");
  if (actual !== TARGET) {
    log("AppResolution: skipped; expected", TARGET, "but running in", actual);
    return;
  }

  const VERSION = "1.0";
  const rect = value => Array.isArray(value) && value.length === 4 && value.every(Number.isFinite) && value[2] > 0 && value[3] > 0;
  const near = (a, b, tolerance = 0.51) => Array.isArray(a) && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < tolerance);
  const same = (a, b) => !!a && !!b && !!a.isEqual_(b);
  let enabled = true, saved = null, lastStatus = "", generation = 0;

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
  function array(value) {
    if (Array.isArray(value)) return value;
    if (!value || typeof value.count !== "function" || typeof value.objectAtIndex_ !== "function") return null;
    const n = Number(value.count());
    if (!Number.isSafeInteger(n) || n < 0 || n > 64) return null;
    return Array.from({ length: n }, (_, i) => value.objectAtIndex_(i));
  }
  function keyWindow(app) {
    const connected = app.connectedScenes();
    const scenes = array(Array.isArray(connected) ? connected : connected && connected.allObjects());
    if (!scenes) return { wait: "could not read connected scenes" };
    const WindowScene = cls("UIWindowScene");
    if (!WindowScene) return { wait: "UIWindowScene unavailable" };
    for (const scene of scenes) {
      if (!scene.isKindOfClass_(WindowScene) || Number(scene.activationState()) !== 0) continue;
      const win = scene.keyWindow();
      if (win && Number(win.windowLevel()) === 0 && !win.isHidden()) return { scene, win };
    }
    return { wait: "no active key window" };
  }
  function apply(size) {
    const app = cls("UIApplication").sharedApplication();
    if (!app || Number(app.applicationState()) !== 0) return { wait: "app is not active" };
    const active = keyWindow(app);
    if (active.wait) return active;
    const root = active.win.rootViewController();
    if (!root) return { wait: "no root controller" };
    if (root.presentedViewController()) return { wait: "close the open dialog first" };
    const view = root.viewIfLoaded();
    const parent = view && view.superview();
    if (!parent) return { wait: "root view not attached" };
    if (saved && (!same(saved.view, view) || !same(saved.parent, parent))) restore();
    const bounds = parent.bounds(), frame = view.frame(), transform = view.transform();
    if (!rect(bounds) || !rect(frame)) return { wait: "missing root geometry" };
    if (!near(transform, [1, 0, 0, 1, 0, 0], 1e-6)) return { wait: "non-identity root transform" };
    if (!near(frame, bounds) && (!saved || !near(frame, saved.applied))) {
      restore();
      return { wait: "root uses a custom layout" };
    }
    const screen = active.scene.screen();
    const scale = screen ? Number(screen.scale()) : 0;
    if (!Number.isFinite(scale) || scale < 1) return { wait: "screen scale unavailable" };
    const target = geometry(bounds, size, scale);
    if (!rect(target)) return { wait: "invalid viewport geometry" };
    if (near(target, bounds)) {
      restore();
      return { done: "viewport fits the full view" };
    }
    if (!saved) saved = { view, parent, original: frame, clips: !!view.clipsToBounds(), applied: target };
    saved.applied = target;
    if (!near(frame, target)) view.setFrame_(target);
    if (!near(view.frame(), target)) {
      restore();
      return { done: "app kept its own layout" };
    }
    if (!view.clipsToBounds()) view.setClipsToBounds_(true);
    return { done: `${size.join("x")} viewport set at ${target.join(",")} pt` };
  }
  function refresh() {
    const token = ++generation;
    try {
      const raw = String(pref("viewport") || "").trim();
      const size = parse(raw);
      if (!enabled || !size) {
        restore();
        status(!enabled ? "viewport disabled" : raw ? "invalid Viewport; using full size" : "Viewport is empty; using full size");
        return;
      }
      const delays = [0.25, 0.75, 1.5];
      const attempt = step => {
        if (token !== generation) return;
        try {
          const result = apply(size);
          if (result.done) status(result.done);
          else if (step === delays.length) status(`viewport not applied: ${result.wait}`);
          else after(delays[step], () => attempt(step + 1));
        } catch (error) { failed(error); }
      };
      attempt(0);
    } catch (error) { failed(error); }
  }
  function failed(error) {
    try { restore(); } catch (_) {}
    status(`viewport stopped: ${String(error)}`);
  }
  log("AppResolution", VERSION, "viewport ready (bounded startup)", TARGET);
  onPrefs(refresh);
  onSwitch(value => { enabled = !!value; refresh(); });
  refresh();
})();
