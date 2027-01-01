// Drag Coefficient: adjust finite animations submitted by SpringBoard only.
(() => {
  let factor = 1, enabled = true, bypass = false;
  const update = () => {
    const raw = pref('coefficient');
    const n = raw == null || raw === '' ? NaN : Number(raw);
    factor = Number.isFinite(n) ? Math.max(.25, Math.min(3, n)) : 1;
  };
  update();
  if (!cls('CALayer') || !cls('CAAnimation')) {
    log('Drag Coefficient: Core Animation unavailable');
    return;
  }
  onPrefs(update);
  onSwitch(on => { enabled = !!on; if (enabled) update(); });
  hook('CALayer', 'addAnimation:forKey:', (layer, orig, animation, key) => {
    if (!enabled || factor === 1 || !animation || bypass ||
        (typeof key === 'string' && key.startsWith('Tilcayo.'))) return orig();
    let previous, eligible = false;
    try {
      // Never unpause a gesture-driven animation or retime a looping effect.
      previous = Number(animation.speed());
      const duration = Number(animation.duration());
      eligible = previous > 0 && Number.isFinite(previous) && duration > 0 && Number.isFinite(duration) &&
        Number(animation.timeOffset()) === 0 && Number(animation.repeatCount()) === 0 &&
        Number(animation.repeatDuration()) === 0;
      if (eligible) animation.setSpeed_(previous / factor);
    } catch (_) {
      return orig();
    }
    if (!eligible) return orig();
    // CALayer copies the animation on submission. Restore the caller's object.
    bypass = true;
    try { return orig(); }
    finally {
      try { animation.setSpeed_(previous); }
      finally { bypass = false; }
    }
  });
  log('Drag Coefficient 1.0: SpringBoard animation timing ready');
})();
