const assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), crypto = require('node:crypto');
const id = 'com.vityaig1.backdrop', dir = 'source/tweaks/Backdrop/';
const catalog = JSON.parse(fs.readFileSync('repo/repo.json'));
const entry = catalog.packages.find(p => p.id === id);
assert(entry, 'Backdrop is in the catalog');
const src = JSON.parse(fs.readFileSync(dir + 'package.json'));
assert.equal(entry.name, 'Backdrop'); assert.equal(entry.version, '1.0'); assert.equal(src.version, entry.version);
assert.equal(entry.app, undefined, 'Backdrop runs in SpringBoard, without an app');
const bytes = fs.readFileSync('repo/' + entry.file);
assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), entry.sha256);
const pkg = JSON.parse(bytes);
assert.deepEqual(fs.readFileSync('repo/' + entry.icon), fs.readFileSync(dir + 'icon.png'));
new vm.Script(pkg.script);
const keys = pkg.prefs.map(p => p.key);
for (const k of ['enabled', 'sensitivity', 'side', 'animation', 'theme', 'openSettings']) assert(keys.includes(k), 'setting ' + k);
const sens = pkg.prefs.find(p => p.key === 'sensitivity');
assert.equal(sens.kind, 'slider'); assert.equal(sens.min, 20); assert.equal(sens.max, 100);
const side = pkg.prefs.find(p => p.key === 'side');
assert.deepEqual(side.options, ['Both', 'Left', 'Right']);
const theme = pkg.prefs.find(p => p.key === 'theme');
assert.deepEqual(theme.options, ['Dark', 'Light']);
for (const token of ["vigBackdropPan:", "UIPanGestureRecognizer", "addGestureRecognizer_(", "setWindowLevel_(1100)", "locationInView:", "dropPath", "arrowPath", "snapshotViewAfterScreenUpdates:", "closeFolderAnimated:", "setContentOffset:animated:", "CATransaction", "newClass('VIGBackdropActions'", "setPref('enabled'", "Material edge swipe back gesture", "inApp = ()", "function appBack", "function installedApps", "function addAppFor", "allInstalledApplications", "popViewControllerAnimated:", "dismissViewControllerAnimated:completion:"]) {
  assert(pkg.script.includes(token), 'script has ' + token);
}
assert(!pkg.script.includes('touchesMoved:withEvent:') && !pkg.script.includes('hitTest:withEvent:'), 'the gesture no longer depends on a hitTest hook');
assert(!pkg.script.includes('ATOB') && !pkg.script.includes('base64'), 'no packed images');
const til = catalog.packages.find(p => p.id === 'com.vityaig1.tilcayo');
assert(til && til.version === '2.2', 'Tilcayo 2.2 untouched');
console.log('Backdrop 1.0: catalog, checksum, settings, icon and script syntax OK');
