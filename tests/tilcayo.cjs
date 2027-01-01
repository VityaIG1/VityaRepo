const assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), crypto = require('node:crypto');
const entries = JSON.parse(fs.readFileSync('repo/repo.json')).packages;
assert.deepEqual(entries.filter(p => p.id === 'com.vityaig1.tilcayo').map(p => [p.name,p.version]), [['Tilcayo','1.0']]);
const packages = entries.map(e => { const b = fs.readFileSync('repo/'+e.file); assert.equal(crypto.createHash('sha256').update(b).digest('hex'), e.sha256); const p = JSON.parse(b); new vm.Script(p.script); return p; }).filter(p => p.id === 'com.vityaig1.tilcayo');
function env(prefs, classes, opts = {}) {
  let now = 0, timer = 0, onPrefs, onSwitch;
  const queue = new Map(), calls = {}, lines = [], schedule = (s,f,repeat) => {
    const id = ++timer; queue.set(id, { at: now+s*1000, period: repeat ? s*1000 : 0, f }); return () => queue.delete(id);
  };
  return { calls, lines, queue, clock: () => now, change: () => onPrefs(), toggle: v => onSwitch(v),
    stall(seconds) { const dt=seconds*1000; now+=dt; for(const t of queue.values()) t.at+=dt; },
    advance(seconds) {
      const until = now+seconds*1000;
      for (let i = 0; i < 20000; i++) {
        const next = [...queue.entries()].sort((a,b) => a[1].at-b[1].at)[0];
        if (!next || next[1].at > until) { now = until; return; }
        const [id,t] = next; now = t.at; if (t.period) t.at += t.period; else queue.delete(id); t.f();
      }
      throw Error('unbounded timer');
    },
    run: script => vm.runInNewContext(script, { test: opts.test, Array, Date: { now: () => now }, cls: k => classes[k] || null, views: opts.views || (()=>[]), whenGone: () => {},
      hook: (k,m,f) => { calls[m] = f; return true; }, pref: k => prefs[k], setPref: (k,v)=>{prefs[k]=v;onPrefs();}, log: (...l) => lines.push(l.join(' ')),
      every: (s,f) => schedule(s,f,true), after: (s,f) => schedule(s,f,false), onPrefs: f => onPrefs = f, onSwitch: f => onSwitch = f }) };
}
const nextID = (() => { let i = 0; return () => ++i; })();
function native(fields = {}) {
  const id=nextID();
  return Object.assign({hash:()=>id, isEqual_:other=>this===other, call(sel,...args) {
    const name = sel.replace(/:/g,'_');
    if (sel === 'respondsToSelector:') return typeof this[args[0].replace(/:/g,'_')] === 'function';
    return this[name](...args);
  }}, fields, {isEqual_: other => !!other && typeof other.hash === 'function' && other.hash() === id});
}
function testCat(mode, compositor = false, effects = false) {
  const prefs={mode,speed:240,gait:10,shade:true,radius:115,moods:effects,dock:effects};
  const win=native(), points=[], drawn=[], appModel=native({isApplicationIcon:()=>true});
  let front=false, locked=false, curveAt=0, liveCurve=null, showDock=true, hiddenPage=false, iconPool, folderPool=[];
  let iconScans=0, followerWrites=0, nativeIconList=false;
  const curves=[], removed=[], physics={}, transforms=[], copies=[];
  function curveFor(key) { return { key, setValues_(p){this.p=Array.from(p, v=>Array.from(v));}, setCalculationMode_(v){this.format=v;}, setDuration_(v){this.duration=v;}, setRemovedOnCompletion_(v){this.removes=v;}, setFillMode_(v){this.fill=v;} }; }
  const cLayer=native({addAnimation_forKey_:(curve,key)=>{assert.equal(key,'Tilcayo.position'); liveCurve=curve; curveAt=j.clock(); curves.push(curve);}, removeAnimationForKey_:key=>{removed.push(key);liveCurve=null;}, presentationLayer:()=>({position:()=>{ if (!liveCurve) return points.at(-1); const n=liveCurve.p.length-1; const t=Math.min(n,(j.clock()-curveAt)/(1000*liveCurve.duration)*n), a=Math.floor(t), b=Math.min(a+1,n); return liveCurve.p[a].map((v,d)=>v+(liveCurve.p[b][d]-v)*(t-a)); }})});
  function v(name) {
    let children=[], parent=null, size=[0,0,0,0], hidden=false, alpha=1, tag=0, center=[];
    let followerCurve=null, followerAt=0;
    const followerLayer=native({addAnimation_forKey_:(curve,key)=>{assert.equal(key,'Tilcayo.follower');followerAt=j.clock();followerCurve=curve;},removeAnimationForKey_:key=>{assert.equal(key,'Tilcayo.follower');followerCurve=null;}});
    function displayedCenter(){
      if(!followerCurve) return center.slice();
      const ps=followerCurve.p, t=Math.min(ps.length-1,(j.clock()-followerAt)/(1000*followerCurve.duration)*(ps.length-1));
      const k=Math.floor(t), a=ps[k], b=ps[Math.min(k+1,ps.length-1)];
      return a.map((x,i)=>x+(b[i]-x)*(t-k));
    }
    const obj=native({ name, setFrame_:r=>{size=r;center=[r[0]+r[2]/2,r[1]+r[3]/2];}, setBounds_:r=>{size=r;}, bounds:()=>size, window:()=>win, superview:()=>parent,
      addSubview_:o=>{children.push(o); o.parent_(obj);}, insertSubview_belowSubview_:(a,b)=>{children.splice(children.indexOf(b),0,a);a.parent_(obj);}, parent_:p=>{parent=p;}, removeFromSuperview:()=>{if(parent) parent.remove_(obj); parent=null;}, remove_:v=>{children=children.filter(o=>o!==v);},
      setHidden_:v=>{hidden=v;}, isHidden:()=>hidden, safeAreaInsets:()=>[20,0,24,0], setTag_:v=>{tag=v;}, tag:()=>tag, viewWithTag_:t=>children.find(o=>o.tag()===t),
      setUserInteractionEnabled_:v=>{assert.equal(v,false);}, setAccessibilityElementsHidden_:()=>{}, setAutoresizingMask_:()=>{}, setClipsToBounds_:()=>{}, setContentMode_:()=>{},
      setTransform_:t=>{if(name==='cat') transforms.push(Array.from(t));}, setImage_:v=>{drawn.push(v);}, setCenter_:p=>{center=[...p];if(name==='cat') points.push(center); else if(name==='copy'||name==='imageCopy') followerWrites++;}, center:displayedCenter, followerAt:()=>followerAt, followerCurve:()=>followerCurve, setAlpha_:v=>{alpha=v;}, alpha:()=>alpha,
      layer:()=>compositor && name==='cat' ? cLayer : compositor && (name==='copy'||name==='imageCopy') ? followerLayer : ({setCornerRadius_:()=>{},setCornerCurve_:()=>{}}),
      snapshotViewAfterScreenUpdates_:()=>{assert(alpha>.01,'take snapshot before hiding original'); const copy=v('copy'); copies.push(copy); return copy;},
      convertRect_fromView_:(b,under)=>under.pos, children:()=>children });
    return obj;
  }
  const root=v('root'); root.setBounds_([0,0,390,844]);
  const mkIcon = (x,y) => { const under=v('under'); under.setBounds_([0,0,54,54]); under.pos=[x,y,54,54]; return { under, icon:native({isHidden:()=>false,window:()=>win,icon:()=>appModel,_iconImageView:()=>under}) }; };
  const near=mkIcon(25,260), far=mkIcon(310,780);
  const lower=mkIcon(105,665), adjacent=mkIcon(201,630), higher=mkIcon(298,595);
  const page=native({isHidden:()=>hiddenPage});
  const ghost=mkIcon(163,707); ghost.icon.superview=()=>page;
  iconPool=[near.icon,far.icon,ghost.icon,lower.icon,adjacent.icon,higher.icon];
  const widget=v('widget'); widget.setBounds_([0,0,130,100]); widget.pos=[125,180,130,100];
  const dock=v('dock'), dockClass=native(); dock.setBounds_([0,0,360,80]); dock.pos=[15,749,360,80];
  dock.isKindOfClass_=type=>type===dockClass;
  let movingPage=false, coastingPage=false;
  const scroll=native({isDecelerating:()=>coastingPage});
  const rootFolderView=Object.assign(v('rootFolder'),{isScrolling:()=>movingPage,scrollView:()=>scroll,superview:()=>root});
  const rootFolder=native({rootFolderView:()=>rootFolderView});
  const ctl=native({viewIfLoaded:()=>root,rootFolderController:()=>rootFolder}), shell=native({homeScreenViewController:()=>ctl}), scene=native({homeScreenController:()=>shell}), mgr=native({embeddedDisplayWindowScene:()=>scene});
  const app=native({ windowSceneManager:()=>mgr, accessibilityFrontMostApplication:()=>front?native({bundleIdentifier:()=> 'test.app'}):null });
  const lock=native({isUILocked:()=>locked});
  const opened=[];
  const j=env(prefs, {NSURL:native({URLWithString_:s=>s}), LSApplicationWorkspace:native({defaultWorkspace:()=>native({openURL_:s=>{opened.push(s);return true;}})}), UIApplication:{sharedApplication:()=>app}, SBLockScreenManager:native({sharedInstance:()=>lock}),
    SBDockView:dockClass, UILabel:dockClass, UIView:{alloc:()=>({initWithFrame_:r=>{const o=v('overlay');o.setFrame_(r);return o;}})},
    UIImageView:{alloc:()=>({initWithImage_:art=>{
      if (art?.fixtureIcon) { const o=v('imageCopy'); copies.push(o); return o; }
      return v(root.children().length ? 'image' : 'cat');
    }})},
    CAKeyframeAnimation: compositor ? native({animationWithKeyPath_:curveFor}) : null, NSValue: compositor ? native({valueWithCGPoint_:p=>p}) : null,
    NSData:{alloc:()=>({initWithBase64EncodedString_options_:s=>{assert.equal(Buffer.from(s,'base64').subarray(1,4).toString(),'PNG');return s;}})}, UIImage:{imageWithData_:s=>s} }, {test:physics, views:k=>{if(k==='SBIconView'){iconScans++;const list=effects?[...iconPool,widget]:[near.icon,far.icon,widget];return nativeIconList?native({count:()=>list.length,objectAtIndex_:i=>list[i]}):list;} if(k==='SBFolderIconView')return folderPool; return k==='SBDockView'&&showDock?[dock]:[]; }});
  const apis = `Object.assign(test, {
    planPath, intersects, state:()=>state, xy:()=>[x,y],
    moveTo:(a,b,c,d)=>{x=a;y=b;dx=c;dy=d;}, corner:()=>jumpAt,
    dock:()=>dockPosition(Date.now()), rescan:()=>{dockAt=-Infinity;iconScanned=null;shadeAt=-Infinity;},
    sleeping:sleepBlend, sleepView:()=>bedView, zView:()=>zView,
    perches:()=>perches, hops:()=>hops, air:()=>air, snakeGap:()=>snakeGap, makeHops, rememberLanding, recent:()=>recentLandings.length });`;
  j.run(effects ? packages[0].script.replace(/}\)\(\);\s*$/,apis+'})();') : packages[0].script);
  if (effects) {
    prefs.starRepo=true; j.change(); j.change();
    assert.equal(prefs.starRepo,false); assert.deepEqual(opened,['https://github.com/VityaIG1/VityaRepo']);
    const wait = (name,timeout=18) => {
      for(let i=0;i<timeout*40;i++){if(physics.state()===name)return; j.advance(.025);}
      assert.fail(`expected ${name}, got ${physics.state()}: ${j.lines}`);
    };
    const b = [0,200,0,200], boxes = [[65,40,70,120]];
    const path = physics.planPath([15,100],[185,100],b,boxes,6);
    assert.deepEqual(Array.from(path.at(-1)),[185,100]);
    assert(path.some(p=>p[1]<=34 || p[1]>=166),'widget detour');
    assert(path.every((p,i)=>!physics.intersects(i===0?[15,100]:path[i-1],p,[59,34,141,166])));
    assert(physics.planPath([100,100],[185,100],b,boxes,6).length, 'escape an icon on a mode change');
    prefs.shade=false; prefs.moods=false; hiddenPage=true; j.change(); j.advance(.08);
    assert.equal(physics.state(),'dockIdle','lands directly on Dock instead of walking');
    const base=Array.from(physics.xy());
    assert(Math.abs(base[1]-physics.dock().y)<.001);
    wait('dockWalk'); j.advance(.24);
    assert(Math.abs(physics.xy()[0]-base[0])>10,'cat walks along Dock before the show');
    wait('dockPlay'); wait('flip'); const takeoff=Array.from(physics.xy());
    j.advance(.35);
    assert.deepEqual(Array.from(physics.xy()),takeoff,'flip keeps its new Dock anchor');
    assert(transforms.some(t=>Math.abs(t[0])>.62 && t[3]<-.65),'body turns upside down during flip');
    wait('jump');
    assert(physics.perches().length>=3,'parkour scans with icon shade off');
    assert(!physics.perches().some(p=>p[0]===163),'hidden page icon cannot be a landing');
    const from=physics.air().from.slice(), first=physics.air().to.slice();
    assert.deepEqual(Array.from(from),takeoff);
    assert(first[1]<from[1],'leaps directly from Dock after flip');
    assert(physics.hops().length>=2,'multiple icon ledges plus Dock return');
    j.advance(.23);
    if (compositor) assert(curves.some(c=>c.p.some(p=>p[1]<from[1]-35)),'arc sampled for compositor');
    else assert(points.at(-1)[1]<from[1]-20,'arc visible on fallback');
    assert(transforms.some(([a,b,c,d])=>Math.abs(b)>.08 && d<.98),'stretches and rotates');
    wait('perch'); assert.deepEqual(Array.from(physics.xy()),Array.from(first));
    wait('dockRest'); const returned=Array.from(physics.xy());
    assert.equal(returned[1],base[1],'lands on the Dock');
    assert.notEqual(returned[0],takeoff[0],'lands on the other side');
    assert(physics.recent()>=2,'landings enter the route history');
    wait('dockStroll'); wait('doze'); const sleepAt=Array.from(physics.xy());
    assert.notEqual(sleepAt[0],returned[0],'walks along Dock before sleeping'); j.advance(.3);
    assert(physics.sleeping(j.clock())>.15 && physics.sleeping(j.clock())<.70,'smooth doze');
    assert(physics.sleepView().alpha()>0 && physics.sleepView().alpha()<1);
    wait('sleep'); j.advance(.35);
    assert.equal(physics.sleepView().alpha(),1);
    j.advance(.35); assert.deepEqual(Array.from(physics.xy()),sleepAt,'sleep stays on the Dock');
    assert(physics.zView().alpha()>0,'animated Z sprite');
    const fingers={count:()=>1,anyObject:()=>({phase:()=>phase,locationInView_:()=>[sleepAt[0],sleepAt[1]+5]})};
    let phase=0,calls=0; const event={type:()=>0,allTouches:()=>fingers};
    j.calls['sendEvent:'](win,()=>{calls++;},event);
    phase=3; j.calls['sendEvent:'](win,()=>{calls++;},event);
    assert.equal(calls,2,'passes taps to UIKit'); assert.equal(physics.state(),'wake','tap wakes the cat');
    j.advance(.3); assert(physics.sleepView().alpha()>0 && physics.sleepView().alpha()<1,'smooth wake');
    wait('dockIdle'); assert(physics.sleepView().isHidden()); assert(physics.zView().isHidden());
    const varied=Array.from({length:12},(_,i)=>mkIcon(24+i%4*88,250+Math.floor(i/4)*122));
    iconPool=varied.map(e=>e.icon); physics.rescan(); wait('jump');
    const opening=new Set();
    for (let round=0; round<4; round++) {
      const route=physics.makeHops().slice(0,-1);
      assert(route.length>=4,'route uses multiple distinct icons');
      assert.equal(new Set(route.map(p=>p.join())).size,route.length);
      opening.add(route[0].join()); route.forEach(physics.rememberLanding);
    }
    assert(opening.size>=3,'recent landings produce fresh openings on the same page');
    assert(physics.recent()<=22,'landing history stays bounded');
    iconPool=[]; physics.rescan(); j.advance(.3);
    assert(['dockRest','dockStroll','doze'].includes(physics.state()),'a changing page cancels unavailable landing targets');
    assert.equal(physics.xy()[1],base[1]);
    wait('sleep'); wait('flip'); wait('doze');
    assert.equal(physics.xy()[1],base[1],'no icons: stays at the Dock and naps');
    showDock=false; physics.rescan(); j.advance(.075);
    assert.equal(physics.state(),'dockWait'); assert(root.children()[0].isHidden(),'no movement when the Dock is missing');
    showDock=true; physics.rescan(); j.advance(.075);
    assert.equal(physics.state(),'dockIdle'); assert(!root.children()[0].isHidden());
    assert.deepEqual(Array.from(physics.xy()),base);
    prefs.scale=250; j.change(); wait('dockReady');
    const highApp=mkIcon(14,170), highFolder=mkIcon(290,190), dockDecoy=mkIcon(60,680);
    highApp.icon.icon=()=>native({applicationBundleIdentifier:()=> 'test.sparse'});
    highApp.icon.iconImageView=highApp.icon._iconImageView; delete highApp.icon._iconImageView;
    highFolder.icon.icon=()=>native({isFolderIcon:()=>true});
    highFolder.icon.bounds=highFolder.under.bounds; highFolder.icon.pos=highFolder.under.pos; delete highFolder.icon._iconImageView;
    dockDecoy.icon.superview=()=>dock;
    iconPool=Array(104).fill(null).concat([dockDecoy.icon,highApp.icon]); folderPool=[highFolder.icon]; nativeIconList=true; physics.rescan();
    wait('jump',1.5);
    assert.equal(physics.perches().length,2,'late sparse page yields the distant app and folder, not the Dock icon');
    assert(physics.air().from[1]-physics.air().to[1]>400,'jumps from Dock to a high row with a large cat');
    assert.equal(physics.hops().length,2,'route includes a second ledge and a return to Dock');
    wait('perch'); wait('dockRest'); wait('doze');
    prefs.scale=100; nativeIconList=false; folderPool=[];
    prefs.dock=false; j.change(); assert.equal(physics.state(),'walk','toggle restores free roaming');
    prefs.mode='DVD'; prefs.speed=20; j.change(); j.advance(.2);
    physics.moveTo(357.85,811.85,1,1); j.advance(.025);
    assert(physics.corner()>j.clock()-30,'DVD corner hop without footprints');
    prefs.mode='Aisles'; j.change();
    physics.moveTo(100,230,1,0); j.advance(4);
    const dockIcon=mkIcon(32,675); dockIcon.icon.superview=()=>dock;
    iconPool=[near.icon,far.icon,ghost.icon,lower.icon,adjacent.icon,higher.icon,dockIcon.icon];
    prefs.mode='Patrol'; prefs.speed=160; prefs.dock=false; prefs.followIcons=true; prefs.shade=false;
    j.change(); j.advance(.4);
    assert.equal(copies.length,4,'only grid apps follow; Dock, widget and hidden page are not copied');
    assert([near,lower,adjacent,higher].every(e=>e.under.alpha()===0));
    assert([far,ghost,dockIcon].every(e=>e.under.alpha()===1));
    const start=copies.map(c=>c.center()); j.advance(1);
    assert(copies.every((c,i)=>c.center().join()!==start[i].join()),'all four followers move');
    assert(new Set(copies.map(c=>c.center().join())).size===4,'followers use different positions');
    assert(copies.every(c=>c.center()[1]<=722),'snake stays above Dock');
    assert.equal(copies.length,4,'rescanning retains existing copies');
    iconPool=iconPool.filter(e=>e!==near.icon); physics.rescan(); j.advance(.2);
    assert.equal(near.under.alpha(),1,'restore removed icon');
    assert.equal(copies.filter(c=>c.superview()).length,3);
    prefs.dock=true; j.change(); j.advance(.25);
    assert(copies.every(c=>!c.superview()) && [lower,adjacent,higher].every(e=>e.under.alpha()===1),'Dock toggle stops and restores followers');
    assert.equal(copies.length,4,'enabled Dock mode prevents fresh snapshots');
    prefs.dock=false; j.change(); j.advance(.25);
    assert.equal(copies.filter(c=>c.superview()).length,3);
    front=true; j.calls['frontDisplayDidChange:'](null,()=>{},native({bundleIdentifier:()=> 'test.app'}));
    assert(copies.every(c=>!c.superview()) && [lower,adjacent,higher].every(e=>e.under.alpha()===1),'restore icons on leaving the Home Screen');
    showDock=false; physics.rescan();
    const alt=mkIcon(25,260), missing=mkIcon(100,260);
    delete alt.icon._iconImageView;
    alt.icon.iconImageView=()=>alt.under;
    alt.icon.icon=()=>native({applicationBundleID:()=> 'test.alt'});
    alt.under.displayedImage=()=>({fixtureIcon:true});
    alt.under.snapshotViewAfterScreenUpdates_=()=>assert.fail('direct icon image preferred');
    missing.under.snapshotViewAfterScreenUpdates_=()=>{throw new Error('cannot snapshot');};
    iconPool.push(alt.icon,missing.icon);
    front=false; j.calls['frontDisplayDidChange:'](null,()=>{},null); j.advance(.35);
    assert.equal(physics.dock(),null,'Dock geometry unavailable');
    assert.equal(copies.filter(c=>c.superview()).length,4,'grid still follows when Dock lookup returns nothing');
    assert.equal(alt.under.alpha(),0,'direct image works with alternate view and bundle selectors');
    assert.equal(missing.under.alpha(),1,'unavailable icon stays put without disabling the rest');
    assert.equal(dockIcon.under.alpha(),1,'Dock ancestry independently excludes the icon');
    assert(j.lines.some(l=>l.includes('4 moving / 5 eligible')));
    const activeCopies=copies.filter(c=>c.superview()), before=activeCopies.map(c=>c.center().join());
    j.advance(.5);
    assert(activeCopies.every((c,i)=>c.center().join()!==before[i]),'followers keep moving with no Dock geometry');
    prefs.followIcons=false; j.change(); j.advance(.25);
    assert.equal(alt.under.alpha(),1,'image-view fallback also restores the original');
    assert(copies.every(c=>!c.superview()) && [lower,adjacent,higher].every(e=>e.under.alpha()===1),'turning follow off restores original grid');
    const labeled=mkIcon(25,260), folder=mkIcon(105,260), dockFolder=mkIcon(280,265);
    const label=v('appName'), folderLabel=v('folderName'), dockLabel=v('dockFolderName');
    label.setAlpha_(.7);
    labeled.icon._labelView=()=>label;
    folder.icon.icon=()=>native({isFolderIcon:()=>true});
    delete folder.icon._iconImageView;
    folder.icon.folderIconImageView=()=>folder.under;
    folder.icon.subviews=()=>[folder.under,folderLabel];
    folderLabel.isKindOfClass_=t=>t===dockClass;
    dockFolder.icon.icon=()=>native({isFolderIcon:()=>true});
    dockFolder.icon.superview=()=>dock; dockFolder.icon.labelView=()=>dockLabel;
    iconPool=[labeled.icon,folder.icon,dockFolder.icon];
    folderPool=[folder.icon,dockFolder.icon]; // Subtype enumeration must not duplicate icons.
    prefs.followIcons=true; prefs.speed=695; prefs.mode='Patrol';
    j.change(); j.advance(.22);
    const small=copies.filter(c=>c.superview());
    assert.equal(small.length,2,'an app and a folder follow; Dock folder is excluded');
    assert(small.every(c=>c.bounds()[2]===40.5 && c.bounds()[3]===40.5),'75% size');
    assert.equal(physics.snakeGap(),43.5,'three-point nominal gap');
    assert.equal(label.alpha(),0); assert.equal(folderLabel.alpha(),0); assert.equal(dockLabel.alpha(),1);
    const writes=followerWrites, scans=iconScans;
    j.advance(1.5);
    if(compositor) assert.equal(followerWrites,writes,'compositor moves icons without bridge center writes');
    else assert(followerWrites-writes>8 && followerWrites-writes<=156,'timer fallback updates both icons together');
    assert(iconScans-scans<=2,'no repeated full scans in the motion loop');
    assert.equal(copies.filter(c=>c.superview()).length,2);
    prefs.speed=700; j.change();
    assert(copies.every(c=>!c.superview()),'at 700 stop following immediately');
    assert.equal(label.alpha(),.7); assert.equal(folderLabel.alpha(),1);
    assert.equal(labeled.under.alpha(),1); assert.equal(folder.under.alpha(),1);
    const catBefore=Array.from(physics.xy());
    prefs.speed=800; j.change(); j.advance(.2);
    assert(copies.every(c=>!c.superview()),'at 800 do not attach followers');
    assert.notDeepEqual(Array.from(physics.xy()),catBefore,'the speed limit only applies to followers');
    prefs.speed=240; j.change(); j.advance(.22);
    assert.equal(copies.filter(c=>c.superview()).length,2,'slow down to resume without reinjecting');
    if (compositor) {
      const dense=Array.from({length:24},(_,i)=>mkIcon(25+(i%4)*88,86+Math.floor(i/4)*88));
      iconPool=dense.map(e=>e.icon); folderPool=[]; physics.rescan();
      j.advance(2.8);
      const chain=copies.filter(c=>c.superview());
      assert.equal(chain.length,24,'no missing tail on a dense page');
      assert(chain.every(c=>c.followerCurve()),'every icon receives a native curve');
      assert.equal(new Set(chain.map(c=>c.followerAt())).size,1,'all icons use the same compositor time');
      assert.equal(chain[0].followerAt(),curveAt,'the cat and the chain start on the same tick');
      assert.equal(chain[0].followerCurve().duration,liveCurve.duration,'the cat and chain have the same lookahead');
      assert(liveCurve.duration>=.65,'curves keep moving through a temporary JS stall');
      const points=chain.map(c=>c.center());
      const distances=points.slice(1).map((p,i)=>Math.hypot(p[0]-points[i][0],p[1]-points[i][1]));
      assert(distances.every(d=>d>19 && d<48),`tail stays compact through turns: ${distances}`);
      j.advance(.009);
      assert(chain.every((c,i)=>Math.hypot(c.center()[0]-points[i][0],c.center()[1]-points[i][1])>.12),'all 24 interpolate between timer ticks');
      const stalled=chain.map(c=>c.center()), catAt=cLayer.presentationLayer().position();
      j.stall(.32);
      assert(chain.every((c,i)=>Math.hypot(c.center()[0]-stalled[i][0],c.center()[1]-stalled[i][1])>4),'all 24 move during a 320ms JS stall');
      const catAfter=cLayer.presentationLayer().position();
      assert(Math.hypot(catAt[0]-catAfter[0],catAt[1]-catAfter[1])>8,'the cat keeps moving during the same stall');
      const sameChain=chain.slice(); dense[0].under.setAlpha_(.8); physics.rescan(); j.advance(.45);
      assert.deepEqual(copies.filter(c=>c.superview()),sameChain,'rescan keeps and does not regather the active chain');
      assert.equal(dense[0].under.alpha(),0,'a system redraw does not leave a duplicate icon behind');
      prefs.followIcons=false; j.change();
      assert.equal(dense[0].under.alpha(),.8,'restore the most recent system opacity');
      assert(chain.every(c=>!c.superview()&&!c.followerCurve()),'remove all native animations on disable');
    }
    prefs.followIcons=true; prefs.moods=true; prefs.mode='Patrol'; j.change();
    j.advance(1.4); assert(copies.some(c=>c.superview()),'parade active before swipe');
    movingPage=true; j.advance(.15);
    assert(copies.every(c=>!c.superview()),'no clones interfere with page flip');
    const swipeScans=iconScans, stillRoaming=Array.from(physics.xy());
    movingPage=false; coastingPage=true; j.advance(.4);
    assert.equal(iconScans,swipeScans,'no icon scan while page decelerates');
    assert.notDeepEqual(Array.from(physics.xy()),stillRoaming,'cat keeps moving independently');
    coastingPage=false; j.advance(1.4);
    assert(copies.some(c=>c.superview()) && iconScans>swipeScans,'parade reattaches after paging settles');
    for (let i=0;i<36;i++) {
      const before=Array.from(physics.xy()); j.advance(.2);
      assert.equal(physics.state(),'walk','no idle or dash transition during following');
      assert(Math.hypot(physics.xy()[0]-before[0],physics.xy()[1]-before[1])>1,'no halt in roaming');
    }
    {
    prefs.dock=false; prefs.followIcons=false; prefs.tap=false; prefs.mode='Patrol'; j.change(); j.advance(.1);
    const view=root.children()[0].children()[0];
    const shown=()=>Array.from(compositor ? cLayer.presentationLayer().position() : view.center());
    const start=shown();
    let fingerPos=start.slice(), eventPhase=0, touchCount=1, forwarded=0;
    const dragEvent={type:()=>0,allTouches:()=>({count:()=>touchCount,anyObject:()=>({phase:()=>eventPhase,locationInView_:()=>fingerPos})})};
    const touchAt=(phase,p)=>{eventPhase=phase;fingerPos=p;j.calls['sendEvent:'](win,()=>{forwarded++;},dragEvent);};
    const side=start[0]>220?-1:1;
    touchAt(0,start); j.advance(.02); touchAt(1,[start[0]+side*40,start[1]-25]); j.advance(.04);
    assert.equal(physics.state(),'grab','drag works with tap reactions off');
    assert(Math.abs(physics.xy()[0]-start[0])>30,'cat follows finger');
    const angle=t=>t[1]*Math.sign(t[0]);
    assert.equal(Math.sign(angle(transforms.at(-1))),side,'leans with the finger');
    touchAt(1,[start[0]+side*17,start[1]-42]); j.advance(.045);
    assert.equal(Math.sign(angle(transforms.at(-1))),-side,'leans the other way on reversal');
    touchAt(3,fingerPos); assert.equal(physics.state(),'walk'); assert.equal(forwarded,4,'keeps UIKit event delivery intact');
    j.advance(.35); touchAt(0,shown());
    j.advance(.025); touchAt(1,[fingerPos[0],fingerPos[1]+25]); assert.equal(physics.state(),'grab');
    touchCount=2; touchAt(1,fingerPos); assert.equal(physics.state(),'walk','second finger cancels safely'); touchCount=1;
    prefs.drag=false; j.change(); j.advance(.03); touchAt(0,shown());
    touchAt(1,[fingerPos[0],fingerPos[1]+40]); assert.equal(physics.state(),'walk','drag switch is independent'); touchAt(3,fingerPos);
    showDock=true; prefs.dock=true; prefs.drag=true; j.change(); wait('dockIdle');
    const dockY=physics.xy()[1]; touchAt(0,shown()); j.advance(.025);
    touchAt(1,[fingerPos[0]+12,fingerPos[1]-105]); assert.equal(physics.state(),'grab');
    touchAt(3,fingerPos); assert.equal(physics.state(),'jump','release returns to Dock in a jump');
    wait('dockRest'); assert.equal(physics.xy()[1],dockY);
    }
    assert(j.lines.every(l=>!l.includes('unavailable')&&!l.includes('TypeError')));
    j.toggle(false);
    assert.equal(label.alpha(),.7); assert.equal(folderLabel.alpha(),1); assert.equal(j.queue.size,0); assert.equal(root.children().length,0);
    return;
  }
  j.advance(.45); assert(points.length); assert(j.lines.some(l=>l.includes('overlay ready')));
  if (mode==='Patrol') { assert(near.under.children().some(o=>o.alpha()>0)); assert.equal(far.under.children().length,0); }
  j.advance(6); assert(new Set(drawn).size>=3);
  assert(points.every(([x,y])=>x>=31.999&&x<=358.001&&y>=31.999&&y<=812.001));
  const positions = compositor ? curves.map(c=>c.p[0]) : points;
  if (mode==='DVD') { assert(positions.some((p,i)=>i>1&&p[0]<positions[i-1][0])); assert(positions.some((p,i)=>i>1&&p[1]<positions[i-1][1])); }
  if (compositor) {
    assert(curves.length > 30 && curves.length < 50);
    assert(curves.every(c=>c.key==='position'&&c.format==='linear'&&Math.abs(c.duration-.42)<1e-8&&c.p.length===8&&c.removes===false));
    assert(points.length < 8, 'display frames must not be driven by setCenter');
  }
  const stop=points.length; front=true; j.calls['frontDisplayDidChange:'](null,()=>{},native({bundleIdentifier:()=> 'test.app'})); j.advance(1); assert.equal(points.length,stop); assert.equal(near.under.children().length,0);
  front=false; j.calls['frontDisplayDidChange:'](null,()=>{},null); assert(points.length>stop, 'same-turn start');
  locked=true; j.advance(1); const pause=points.length; j.advance(1); assert.equal(points.length,pause);
  locked=false; j.advance(1); assert(points.length>pause);
  const cat = root.children()[0].children()[0];
  const frameCount = () => drawn.length;
  prefs.mode={toString:()=> ' dvd '}; prefs.speed={toString:()=> '800'}; prefs.gait={toString:()=> '24'}; prefs.scale={toString:()=> '350'}; prefs.shade={toString:()=> 'false'};
  j.change(); assert.equal(cat.bounds()[2],224); assert.equal(near.under.children().length,0);
  if (compositor) assert(Math.abs(curves.at(-1).p[7][1]-curves.at(-1).p[0][1])>40,'new DVD path and speed');
  const fast=frameCount(); j.advance(.9); assert(frameCount()-fast>=15,'new gait');
  prefs.gait='2'; j.change(); const slow=frameCount(); j.advance(.9); assert(frameCount()-slow<=3,'slower gait');
  front=true; j.calls['frontDisplayDidChange:'](null,()=>{},native({bundleIdentifier:()=> 'test.app'}));
  prefs.scale='50'; prefs.mode='Patrol'; prefs.speed='20';
  const away=points.length;
  j.calls['frontDisplayDidChange:'](null,()=>{},null); assert.equal(points.length,away,'front getter still on app');
  front=false; j.advance(.021); assert.equal(cat.bounds()[2],32,`early retry: ${mode}/${compositor}, ${JSON.stringify([...j.queue].map(([id,t])=>[id,t.at-j.clock()]))}, ${j.lines}`);
  if (compositor) {
    const c=curves.at(-1); assert(Math.abs(c.p[7][0]-c.p[0][0])<=9.1,'new low speed');
    assert(removed.length > 0,'animation cleaned up');
  }
  j.advance(.5); j.toggle(false); assert.equal(j.queue.size,0); assert.equal(root.children().length,0); assert.equal(near.under.children().length,0);
  assert.deepEqual(j.lines, ['Tilcayo 1.0: Home Screen overlay ready '+(compositor ? '(Core Animation)' : '(timer fallback)')]);
}
for (const mode of ['Patrol','DVD','Wander']) for (const compositor of [false,true]) testCat(mode, compositor);
for (const [key,min,max] of [['speed',20,800],['gait',2,24],['scale',30,350],['radius',45,240]]) { const row=packages[0].prefs.find(p=>p.key===key); assert.deepEqual([row.min,row.max],[min,max]); }
assert(!packages[0].prefs.some(p=>p.key==='paws'));
assert(!packages[0].script.includes('paw-'));
for (const compositor of [false,true]) testCat('Patrol', compositor, true);
assert.equal(packages[0].prefs.find(p=>p.key==='followIcons').default,false);
assert.deepEqual(packages[0].prefs.filter(p=>p.kind==='note').map(p=>p.key),[]);
console.log('Tilcayo 1.0: package integrity, movement, late/sparse Dock parkour and sleep, icon snake, folders, label restoration, spacing, throttling and speed guard OK');
