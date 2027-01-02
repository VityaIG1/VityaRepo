const assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), crypto = require('node:crypto');
const id = 'com.vityaig1.snowdock', dir = 'source/tweaks/SnowDock/';
const catalog = JSON.parse(fs.readFileSync('repo/repo.json'));
const entry = catalog.packages.find(p => p.id === id);
assert(entry, 'SnowDock is in the catalog');
const src = JSON.parse(fs.readFileSync(dir + 'package.json'));
assert.equal(entry.name, 'SnowDock'); assert.equal(entry.version, '1.0'); assert.equal(src.version, entry.version);
assert.equal(entry.section, 'Home Screen');
assert.equal(entry.app, undefined, 'SnowDock runs in SpringBoard, without an app');
const bytes = fs.readFileSync('repo/' + entry.file);
assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), entry.sha256);
const pkg = JSON.parse(bytes);
assert.equal(pkg.script, fs.readFileSync(dir + 'tweak.js', 'utf8'));
assert.deepEqual(fs.readFileSync('repo/' + entry.icon), fs.readFileSync(dir + 'icon.png'));
assert.equal(entry.icon, 'icons/' + id + '.png');
new vm.Script(pkg.script);
const keys = pkg.prefs.map(p => p.key);
for (const k of ['balls', 'scale', 'power', 'regrow', 'flakes', 'band', 'splat', 'merge']) assert(keys.includes(k), 'setting ' + k);
const ranges = { balls: [1, 40], scale: [50, 200], power: [30, 250], regrow: [4, 180], flakes: [0, 80], band: [10, 40] };
for (const [k, [min, max]] of Object.entries(ranges)) {
  const p = pkg.prefs.find(x => x.key === k);
  assert.equal(p.kind, 'slider', k + ' is a slider');
  assert.equal(p.min, min); assert.equal(p.max, max);
}
for (const k of ['splat', 'merge']) {
  const p = pkg.prefs.find(x => x.key === k);
  assert.equal(p.kind, 'switch'); assert.equal(p.default, true);
}
for (const token of ['SnowDock 1.0', 'readSettings', "pref(", 'snowball', 'splat(', 'respondsToSelector:', "cls('UIView')"]) {
  assert(pkg.script.includes(token), 'script has ' + token);
}
assert(!pkg.script.includes('CGPath'), 'no Core Graphics paths from script');
const til = catalog.packages.find(p => p.id === 'com.vityaig1.tilcayo');
assert(til && til.version === '2.2', 'Tilcayo 2.2 untouched');
const bd = catalog.packages.find(p => p.id === 'com.vityaig1.backdrop');
assert(bd && bd.version === '1.0', 'Backdrop 1.0 untouched');
console.log('SnowDock 1.0: catalog, checksum, settings, icon and script syntax OK');
