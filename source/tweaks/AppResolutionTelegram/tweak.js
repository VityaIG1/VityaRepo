// AppResolution 1.0 — an in-app presentation transform. No scene, renderer or window changes.
(() => {
  const VERSION = '1.0', ID = 'ph.telegra.Telegraph';
  const kind = name => cls(name);
  const send = (obj, selector, ...args) => obj.call(selector, ...args);
  const has = (obj, selector) => !!obj && !!send(obj, 'respondsToSelector:', selector);
  const same = (a, b) => !!a && !!b && (a === b || !!a.isEqual_(b));
  if (String(kind('NSBundle').mainBundle().bundleIdentifier()) !== ID) return;
  const identity = [1, 0, 0, 1, 0, 0];
  const equal = (a, b, e = 1e-4) => Array.isArray(a) && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < e);
  const rect = v => Array.isArray(v) && v.length === 4 && v.every(Number.isFinite) && v[2] > 1 && v[3] > 1;
  let enabled = true, size, owned, scheduled = false, last = '', revision = 0;

  function status(text) {
    if (last !== text) { last = text; log('AppResolution Telegram:', text); }
  }
  function parse(value) {
    const m = /^(\d{2,5})\s*[xX:\u00d7]\s*(\d{2,5})$/.exec(String(value || '').trim());
    if (!m) return null;
    const pair = [+m[1], +m[2]];
    return pair.every(v => v >= 100 && v <= 8192) ? pair : null;
  }
  function array(value) {
    if (Array.isArray(value)) return value;
    if (!has(value, 'count') || !has(value, 'objectAtIndex:')) return [];
    const n = Number(value.count());
    return Number.isSafeInteger(n) && n >= 0 && n < 64 ? Array.from({ length: n }, (_, i) => value.objectAtIndex_(i)) : [];
  }
  function normal(win) {
    return !!win && !win.isHidden() && Math.abs(Number(win.windowLevel())) < 0.01 && !!win.rootViewController();
  }
  function findWindow(hint) {
    if (normal(hint)) return hint;
    const app = kind('UIApplication').sharedApplication();
    if (has(app, 'keyWindow') && normal(app.keyWindow())) return app.keyWindow();
    const scenes = has(app, 'connectedScenes') && app.connectedScenes();
    for (const scene of array(Array.isArray(scenes) ? scenes : has(scenes, 'allObjects') ? scenes.allObjects() : null)) {
      if (!has(scene, 'windows')) continue;
      if (has(scene, 'keyWindow') && normal(scene.keyWindow())) return scene.keyWindow();
      const win = array(scene.windows()).find(normal);
      if (win) return win;
    }
    return has(app, 'windows') ? array(app.windows()).find(normal) : null;
  }
  function restore() {
    if (!owned) return;
    const { view, original, transform } = owned;
    owned = null;
    if (equal(view.transform(), transform)) view.setTransform_(original);
  }
  function apply(hint) {
    if (!enabled || !size) { restore(); return true; }
    const win = findWindow(hint);
    if (!win) return false;
    const root = win.rootViewController();
    const view = root.viewIfLoaded();
    if (!view || !view.superview()) return false;
    if (owned && !same(owned.view, view)) restore();
    const bounds = view.bounds(), parent = view.superview().bounds();
    if (!rect(bounds) || !rect(parent)) return false;
    const current = view.transform();
    if (!equal(current, identity) && (!owned || !equal(current, owned.transform))) return false;
    const width = Math.min(bounds[2], parent[2]), height = Math.min(bounds[3], parent[3]);
    const scene = has(win, 'windowScene') && win.windowScene();
    const screen = (has(scene, 'screen') && scene.screen()) || kind('UIScreen').mainScreen();
    const scale = Math.max(1, Number(screen.scale()) || 1);
    const fit = Math.min(1 / scale, width / size[0], height / size[1]);
    const w = size[0] * fit, h = size[1] * fit;
    const matrix = [w / bounds[2], 0, 0, h / bounds[3], 0, 0];
    if (equal(matrix, identity)) { restore(); status('Viewport already matches the window'); return true; }
    if (!equal(current, matrix)) {
      if (!owned) owned = { view, original: current.slice(), transform: matrix };
      owned.transform = matrix;
      view.setTransform_(matrix);
    }
    if (!equal(view.transform(), matrix)) return false;
    status(`${size.join('x')} → ${Math.round(w)}x${Math.round(h)} pt (display only)`);
    return true;
  }
  function attempt(win) {
    try { return apply(win); }
    catch (error) { try { restore(); } catch (_) {} status(`Viewport not applied: ${error}`); return false; }
  }
  function onWindow(win) {
    if (scheduled || !enabled || !size || !normal(win)) return;
    scheduled = true;
    const token = revision;
    after(0.05, () => { scheduled = false; if (token === revision) attempt(win); });
  }
  function refresh() {
    const token = ++revision;
    size = parse(pref('viewport'));
    if (!enabled || !size) { attempt(); status(enabled ? 'Viewport is empty or invalid; full screen' : 'disabled'); return; }
    if (!attempt()) after(0.6, () => {
      if (token === revision && !attempt()) status('Waiting for Telegram’s key window or layout');
    });
  }
  for (const selector of ['becomeKeyWindow', 'layoutSubviews']) {
    hook('UIWindow', selector, (self, orig) => {
      orig();
      try { onWindow(self); } catch (error) { status(`Window event ignored: ${error}`); }
    });
  }
  onPrefs(refresh);
  onSwitch(value => { enabled = !!value; refresh(); });
  log('AppResolution Telegram', VERSION, 'ready (window events)');
  after(0.05, refresh);
})();
