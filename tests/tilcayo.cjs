const assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), crypto = require('node:crypto');
const entry = JSON.parse(fs.readFileSync('repo/repo.json')).packages.find(p => p.id === 'com.vityaig1.tilcayo');
assert(entry, 'Tilcayo is in the catalog');
const src = JSON.parse(fs.readFileSync('source/tweaks/Tilcayo/package.json'));
assert.equal(entry.version, src.version);
assert.equal(entry.version, '2.2');
const bytes = fs.readFileSync('repo/' + entry.file);
assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), entry.sha256);
assert.deepEqual(fs.readFileSync('repo/' + entry.icon), fs.readFileSync('source/tweaks/Tilcayo/icon.png'));
const pkg = JSON.parse(bytes);
assert.deepEqual(pkg.prefs, src.prefs);
assert.equal(pkg.description, src.description);
assert.equal(pkg.author, 'VityaIG1');
const script = pkg.script;
new vm.Script(script);
assert(!script.includes('/* TILCAYO_ASSETS */'), 'assets are injected');
const art = JSON.parse(script.match(/const ART = (\{.*?\});/)[1]);
for (const key of ['walk-0', 'walk-1', 'walk-2', 'corners', 'sleep', 'sleep-z']) {
  const png = Buffer.from(art[key], 'base64');
  assert(png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), key + ' is a PNG');
}
assert(script.includes("hook('SpringBoard', 'frontDisplayDidChange:'"));
assert(script.includes("hook('UIWindow', 'sendEvent:'"));
const kinds = new Set(['switch', 'slider', 'text', 'choice', 'note']);
const keys = new Set();
for (const p of pkg.prefs) {
  assert(kinds.has(p.kind), p.key + ' kind');
  assert(!keys.has(p.key), 'unique pref ' + p.key); keys.add(p.key);
  assert.equal(typeof p.title, 'string'); assert(p.title.length > 0);
}
const count = pkg.prefs.find(p => p.key === 'count');
assert.deepEqual([count.kind, count.min, count.max, count.step, count.default], ['slider', 1, 10, 1, 1]);
const scale = pkg.prefs.find(p => p.key === 'scale');
assert(scale.min >= 30 && scale.max >= 300);
assert(!pkg.prefs.some(p => p.key === 'followIcons' || p.key === 'starRepo'));
const dockMode = pkg.prefs.find(p => p.key === 'dockMode');
assert.deepEqual([dockMode.kind, dockMode.default], ['switch', true], 'Dock mode is on by default');
assert(!pkg.prefs.some(p => p.key === 'dock'), 'old Dock key is gone');
assert(script.includes('function beginEat') && script.includes("'eatGo'") && script.includes('function endEat'), 'Dock snack code is present');
assert(!pkg.prefs.some(p => /eat|snack/i.test(p.key + ' ' + p.title)), 'Dock snack has no settings switch');
assert(script.includes('function startWall') && script.includes("'wall'") && script.includes('flipDock'), 'wall tricks are present');
assert(script.includes('function eatStand'), 'cat eats beside the icon');
assert(script.includes("tilt = -c.face * 2 * Math.PI * ease(q)"), 'backflip happens in flight from the icon');
assert(!script.includes("set(c, 'flipDock', 660)"), 'no flip after landing on the Dock');
console.log('Tilcayo 2.2: catalog, checksum, settings, assets, Dock snack, wall tricks and script syntax OK');
