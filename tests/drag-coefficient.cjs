const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const entry = JSON.parse(fs.readFileSync('repo/repo.json')).packages.find(p => p.id === 'com.vityaig1.dragcoefficient');
const bytes = fs.readFileSync('repo/' + entry.file);
assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), entry.sha256);
const {prefs,script} = JSON.parse(bytes);
const row = prefs.find(p => p.key === 'coefficient');
assert.deepEqual([row.min,row.max,row.default,row.step],[.25,3,1,.05]);
let value, callback, refresh, toggle;
vm.runInNewContext(script, {
  cls: () => ({}), log() {}, pref: () => value,
  onPrefs: f => refresh=f, onSwitch: f => toggle=f,
  hook: (name,selector,f) => { assert.equal(name,'CALayer'); assert.equal(selector,'addAnimation:forKey:'); callback=f; }
});
function sample(start=1, key='test', options={}) {
  let speed=start, applied, calls=0;
  const animation={speed:()=>speed, setSpeed_:n=>speed=n, duration:()=>options.duration??.4,
    timeOffset:()=>options.offset??0, repeatCount:()=>options.repeat??0, repeatDuration:()=>0};
  callback(null,()=>{ calls++; applied=speed; },animation,key);
  assert.equal(calls,1); assert.equal(speed,start);
  return applied;
}
assert.equal(sample(),1);
value='0.25'; refresh(); assert.equal(sample(),4);
value=3; refresh(); assert.equal(sample(1.5),.5);
assert.equal(sample(1,'Tilcayo.follower'),1);
assert.equal(sample(0),0);
assert.equal(sample(1,'test',{duration:0}),1);
assert.equal(sample(1,'test',{repeat:2}),1);
assert.equal(sample(1,'test',{offset:1}),1);
value=30; refresh(); assert.equal(sample(),1/3);
value=0; refresh(); assert.equal(sample(),4);
toggle(false); assert.equal(sample(),1);
value=2; toggle(true); assert.equal(sample(),.5);
value='invalid'; refresh(); assert.equal(sample(),1);
console.log('Drag Coefficient: settings, finite animation timing, passthrough, restoration and package OK');
