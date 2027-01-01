const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), crypto=require('node:crypto');
const id='com.vityaig1.welcomelabel', base='source/tweaks/WelcomeLabel/';
const entry=JSON.parse(fs.readFileSync('repo/repo.json')).packages.find(p=>p.id===id);
assert.equal(entry.version,'1.0');
const bytes=fs.readFileSync('repo/'+entry.file);
assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),entry.sha256);
assert.deepEqual(fs.readFileSync('repo/'+entry.icon),fs.readFileSync(base+'icon.png'));
const pkg=JSON.parse(bytes), sprite=fs.readFileSync(base+'badge.png');
assert(pkg.script.includes(sprite.toString('base64')));
assert(!pkg.prefs.some(p=>p.key==='tip' || p.key==='template'),'no top greeting note or template row in tweak prefs');
assert.equal(pkg.prefs.at(-1).kind,'switch','Star on GitHub uses a momentary switch');
const probe=pkg.script.replace('  setupActions();','  Object.assign(probe,{greeting,expand,hex,rgb,cycle,resolved});\n  setupActions();');

function simulate({resident=true,stored=new Map(),atria=false,withFirstPage=true,bundle='com.apple.springboard'}={}) {
  const logs=[], calls={}, queue=new Map(), probeApi={}, opened=[], cleanup=[];
  let time=0,hour='12',tz='MSK',seq=0,change,toggle,front=null,locked=false,imgData,pasted=null,imageWritable=true,defaultsWritable=true;
  let switcherVisible=false, envMode=1, pageIndex=0, folderOpen=false, moving=false, coasting=false;
  function native(object={}) {
    object.call=(sel,...a)=>sel==='respondsToSelector:' ? typeof object[a[0].replaceAll(':','_')]==='function' : object[sel.replaceAll(':','_')](...a);
    object.isEqual_=other=>object===other; return object;
  }
  function view(frame=[0,0,390,844]) {
    const v=native({kids:[],frame:()=>frame,bounds:()=>[0,0,frame[2],frame[3]],safeAreaInsets:()=>[48,0,24,0],
      setFrame_:a=>{frame=Array.from(a);},window:()=>({}),isHidden:()=>!!v.hidden,setHidden_:x=>{v.hidden=x;},
      convertRect_toView_:(r,target)=>{const out=r.slice(); for(let q=v;q!==target;q=q.parent){if(!q)return out;out[0]+=q.frame()[0];out[1]+=q.frame()[1];}return out;},
      superview:()=>v.parent,addSubview_:x=>{x.parent=v;v.kids.push(x);},bringSubviewToFront_:()=>{},
      removeFromSuperview:()=>{if(v.parent) v.parent.kids=v.parent.kids.filter(x=>x!==v);v.parent=null;},
      setText_:x=>{v.str=x;},text:()=>v.str,setTextColor_:x=>{v.fg=x;},setImage_:x=>{v.img=x;},
      setAccessibilityLabel_:x=>{v.desc=x;},sizeThatFits_:()=>[v.str?.length*12||60,44],
      setTitle_forState_:x=>{v.caption=x;},setTag_:x=>{v.id=x;},tag:()=>v.id,
      setImage_forState_:x=>{v.symbol=x;},addTarget_action_forControlEvents_:(target,sel,event)=>{v.target=target;v.sel=sel;assert.equal(event,64);},
      setFont_:f=>{v.font=f;},
      layer:()=>native({setCornerRadius_:()=>{},setShadowRadius_:()=>{},setShadowOpacity_:x=>{v.shadowOpacity=x;},setShadowOffset_:()=>{}}),
      endEditing_:()=>{},
    });
    for(const method of ['ClipsToBounds','UserInteractionEnabled','NumberOfLines','AccessibilityViewIsModal','IsAccessibilityElement','AdjustsFontSizeToFitWidth','MinimumScaleFactor','ContentMode','BackgroundColor','TextAlignment','BorderStyle','Placeholder','ClearButtonMode','AutocorrectionType','AutocapitalizationType','KeyboardAppearance','SpellCheckingType','TintColor']) v['set'+method+'_']=()=>{};
    return v;
  }
  const root=view(), firstList=view([0,54,390,720]), page=view([12,18,390,700]), original=view([16,63,285,34]), other=view([16,63,285,34]);
  if (withFirstPage) root.addSubview_(firstList);
  if (atria) {root.addSubview_(page);page.addSubview_(original);view().addSubview_(other);}
  const rootFolderView=Object.assign(view([0,0,390,844]),{
    firstIconListView:()=>withFirstPage ? firstList : null,
    currentPageIndex:()=>pageIndex,
    firstIconPageIndex:()=>0,
    isScrolling:()=>moving, scrollView:()=>scroll
  });
  const scroll=native({isDecelerating:()=>coasting});
  root.addSubview_(rootFolderView);
  function controller(v=view()) {
    const c=native({view:()=>v,viewIfLoaded:()=>v,setModalPresentationStyle_:()=>{},setModalInPresentation_:()=>{},
      presentedViewController:()=>c.child,presentingViewController:()=>c.parent,presentViewController_animated_completion_:d=>{c.child=d;d.parent=c;},
      dismissViewControllerAnimated_completion_:()=>{if(c.parent)c.parent.child=null;c.parent=null;},
      setDelegate_:a=>{c.delegate=a;},setAllowsMultipleSelection_:()=>{},addAction_:()=>{},
      rootFolderController:()=>native({rootFolderView:()=>rootFolderView})});
    return c;
  }
  const ctl=controller(root), grid=native({homeScreenViewController:()=>ctl});
  const switcher=native({isAnySwitcherVisible:()=>switcherVisible,unlockedEnvironmentMode:()=>envMode});
  const scene=native({homeScreenController:()=>grid,switcherController:()=>switcher});
  const mgr=native({embeddedDisplayWindowScene:()=>scene});
  const app=native({accessibilityFrontMostApplication:()=>front,windowSceneManager:()=>mgr});
  const keys=new Map(), names={H:()=>hour,'h:mm a':()=>hour+':00','MMM d, yyyy':()=> 'Jan 1, 2027',EEEE:()=> 'Friday',zzz:()=>tz};
  function url(path) {return native({path:()=>path,URLByAppendingPathComponent_isDirectory_:n=>url(path+'/'+n),isFileURL:()=>true,startAccessingSecurityScopedResource:()=>true,stopAccessingSecurityScopedResource:()=>{}});}
  function data(name,size=350) { return native({name,length:()=>size,writeToURL_atomically_:()=>{if(!imageWritable)return false;imgData=name;return true;}}); }
  const pickerClass=native({instancesRespondToSelector_:()=>true,alloc:()=>native({initWithDocumentTypes_inMode_:(types,mode)=> {assert.deepEqual(Array.from(types),['public.image']);assert.equal(mode,0);return controller();}})});
  const registry={
    NSBundle:native({mainBundle:()=>native({bundleIdentifier:()=>bundle})}),
    UIApplication:native({sharedApplication:()=>app}), SBLockScreenManager:native({sharedInstance:()=>native({isUILocked:()=>locked})}),
    SBMainSwitcherControllerCoordinator:native({sharedInstanceIfExists:()=>switcher}),
    SBIconController:native({sharedInstanceIfExists:()=>native({hasOpenFolder:()=>folderOpen})}),
    NSDate:{date:()=>({})}, NSTimeZone:{localTimeZone:()=>({name:()=>tz,secondsFromGMTForDate_:()=>0})}, NSLocale:{localeWithLocaleIdentifier_:a=>a},
    NSDateFormatter:{alloc:()=>({init:()=>{let p;return {setLocale_:()=>{},setTimeZone_:()=>{},setDateFormat_:a=>{p=a;},stringFromDate_:()=>names[p]()};}})},
    UIDevice:{currentDevice:()=>({systemVersion:()=> '27.0.1',model:()=> 'iPhone'})},
    ARIWelcomeLabelView:atria ? {} : null,
    NSURL:native({URLWithString_:url}), LSApplicationWorkspace:native({defaultWorkspace:()=>native({openURL_:u=>{opened.push(u.path());return true;}})}),
    NSUserDefaults:{standardUserDefaults:()=>native({stringForKey_:k=>stored.get(k),setObject_forKey_:(x,k)=>{if(defaultsWritable)stored.set(k,x);},synchronize:()=>true})},
    NSFileManager:{defaultManager:()=>({URLsForDirectory_inDomains_:()=>[url('/support')],fileExistsAtPath_:()=>!!imgData,attributesOfItemAtPath_error_:()=>({NSFileSize:350}),createDirectoryAtURL_withIntermediateDirectories_attributes_error_:()=>true,removeItemAtURL_error_:()=>{imgData=null;return true;}})},
    NSData:{alloc:()=>({initWithBase64EncodedString_options_:()=>data('original cat')}),dataWithContentsOfURL_:a=>data(a.path().startsWith('/support')?imgData:'chosen file')},
    UIImage:{imageWithData_:d=>({name:d.name,size:()=>[100,100]}),systemImageNamed_:n=>n},
    UIImageView:{alloc:()=>({initWithFrame_:view})}, UILabel:{alloc:()=>({initWithFrame_:view})}, UIView:{alloc:()=>({initWithFrame_:view})},
    UITextField:{alloc:()=>({initWithFrame_:view})}, UIButton:{buttonWithType_:()=>view()}, UIViewController:{alloc:()=>({init:controller})},
    UIColor:{colorWithRed_green_blue_alpha_:(...a)=>a,labelColor:()=> 'label',secondaryLabelColor:()=> 'muted',systemBackgroundColor:()=> 'bg',secondarySystemBackgroundColor:()=> 'secondary'},
    UIFont:{systemFontOfSize_weight_:(s,w)=>({s,w}),systemFontOfSize_:s=>({s,w:0})}, UIDocumentPickerViewController:pickerClass,
    UIAlertController:{alertControllerWithTitle_message_preferredStyle_:(t,m)=>Object.assign(controller(),{title:t,message:m})},
    UIAlertAction:{actionWithTitle_style_handler_:()=>({})}, UIPasteboard:{generalPasteboard:()=>({dataForPasteboardType_:t=>t==='public.png' ? pasted : null})}
  };
  function register(s,fn,period=0){const i=++seq;queue.set(i,{at:time+s*1000,fn,period});return ()=>queue.delete(i);}
  const env={probe:probeApi,Date:{now:()=>time},device:{model:'iPhone13,2'},cls:k=>registry[k],pref:k=>keys.get(k),log:(...s)=>logs.push(s.join(' ')),
    setPref:(k,value)=>{keys.set(k,value);change();},views:k=>k==='ARIWelcomeLabelView'&&atria ? [original,other].filter(v=>!v.isHidden()) : [],
    onPrefs:f=>{change=f;},onSwitch:f=>{toggle=f;},whenGone:(...args)=>cleanup.push(args),after:(s,f)=>register(s,f),every:(s,f)=>register(s,f,s*1000),
    hook:(c,s,f)=>{calls[c+' '+s]=f;}};
  if(resident)env.newClass=(n,c,methods)=>({alloc:()=>({init:()=>({methods})})});
  new vm.Script(probe).runInNewContext(env);
  function advance(seconds){const target=time+seconds*1000;for(let i=0;i<3000;i++) {const a=[...queue].sort((a,b)=>a[1].at-b[1].at)[0];if(!a||a[1].at>target)break;const [k,o]=a;time=o.at;if(o.period)o.at+=o.period;else queue.delete(k);o.fn();}time=target;}
  function click(b){assert(b && b.target,JSON.stringify(logs));if(resident)b.target.methods[b.sel][1](b.target,()=>{},b);else calls['UIControl sendAction:to:forEvent:'](b,()=>{},b.sel,b);advance(.09);}
  function walk(node, acc=[]) { for(const k of node.kids) { acc.push(k); walk(k,acc); } return acc; }
  const children=()=>walk(ctl.child.view().kids[0]);
  const find=s=>children().find(e=>e.caption===s||e.desc===s||e.symbol===s);
  return {logs,calls,root,firstList,ctl,advance,click,children,find,queue,probeApi,stored,keys,original,other,page,opened,cleanup,change:()=>change(),toggle:bool=>toggle(bool),get image(){return imgData;},
    night(){hour='3';tz='PST';},front(b){front=b?native({bundleIdentifier:()=>b}):null;},lock(v){locked=v;},paste(v){pasted=v?data('pasted image'):null;},imageWrites(v){imageWritable=v;},defaultsWrites(v){defaultsWritable=v;},
    switcher(v,m=v?2:1){switcherVisible=v;envMode=m;},setPage(i){pageIndex=i;},folder(v){folderOpen=v;},scrolling(drag,decelerating=false){moving=drag;coasting=decelerating;}}
}

// Non-SpringBoard process guard
{
  const s=simulate({bundle:'com.apple.mobilesafari'});
  assert.equal(s.queue.size,0,'must not run outside SpringBoard');
  assert.equal(s.firstList.kids.length,0);
}

for(const resident of [true,false]) {
  const s=simulate({resident}); const f=s.probeApi;
  assert.deepEqual([0,5,11,12,13,18,22].map(f.greeting),['Good Night','Good Morning','Good Morning','Good Noon','Good Afternoon','Good Evening','Good Night']);
  assert.equal(f.expand('%ios% / %OTHER%',{IOS:'iOS 27'}),'iOS 27 / %OTHER%');
  assert.equal(f.hex('a8c'),'#AA88CC'); assert.equal(f.hex('#zzz'),null);
  assert.equal(f.cycle(9000),0); assert(f.rgb(0)[0]>f.rgb(0)[1]); assert(f.rgb(1/3)[1]>f.rgb(1/3)[0]);
  s.advance(.1);
  const banner=s.root.kids.at(-1);
  assert(banner && banner.parent===s.root && !s.firstList.kids.length,'outside the animated page; still first-page-only');
  assert.equal(banner.kids[1].str,'Good Noon  ·  iOS 27.0.1'); assert.equal(banner.kids[0].img.name,'original cat');
  assert.equal(banner.kids[1].font.s,26,'larger default font size');
  assert.equal(banner.kids[0].frame()[2],36,'larger default leading image');
  s.night(); assert.equal(f.resolved('%GREETING% · %TIMEZONE%'),'Good Night · PST');
  assert.deepEqual(s.calls,{},'no SpringBoard or UIControl hooks');
  s.keys.set('starRepo',true); s.change(); s.change();
  assert.deepEqual(s.opened,['https://github.com/VityaIG1/VityaRepo']); assert.equal(s.keys.get('starRepo'),false);
  // App Switcher & folder hide banner immediately on next refresh
  s.switcher(true,2); s.advance(.3); assert(banner.isHidden(),'hidden in App Switcher');
  s.switcher(false,1); s.advance(.3); assert(!banner.isHidden(),'restored after App Switcher');
  s.folder(true); s.advance(.3); assert(banner.isHidden(),'hidden when folder is open');
  s.folder(false); s.advance(.3); assert(!banner.isHidden());
  if(!resident) {
    assert(!banner.target,'no global UIControl hook for non-resident mode');
    continue;
  }
  s.click(banner); const input=s.children().find(v=>v.str==='%GREETING%  ·  %IOS%'); input.setText_('Hello %DEVICE%');
  s.click(s.find('What are the template variables?'));
  assert(s.ctl.child.child.message.includes('%IOS%')); assert(s.ctl.child.child.message.includes('%GREETING%'));
  s.ctl.child.child.dismissViewControllerAnimated_completion_();
  s.click(s.find('Text color')); s.click(s.find('RGB: Off')); s.click(s.find('Done'));
  s.click(s.find('Change leading image'));
  s.click(s.find('Choose from Files'));const p=s.ctl.child.child; p.dismissViewControllerAnimated_completion_();p.delegate.methods['documentPicker:didPickDocumentsAtURLs:'][1](p.delegate,()=>{},p,[{isFileURL:()=>true,path:()=>'/tmp/image.png'}]);
  s.defaultsWrites(false); s.click(s.find('Save')); assert.equal(s.ctl.child.child.title,'Could not save label'); s.ctl.child.child.dismissViewControllerAnimated_completion_();
  s.defaultsWrites(true); s.imageWrites(false); s.click(s.find('Save'));
  assert.equal(s.ctl.child.child.title,'Text saved'); assert.equal(JSON.parse(s.stored.get(id+'.style')).text,'Hello %DEVICE%');
  s.ctl.child.child.dismissViewControllerAnimated_completion_(); s.imageWrites(true); s.click(s.find('Save'));
  assert.equal(s.ctl.child,null); assert.equal(banner.kids[1].str,'Hello iPhone13,2');
  assert.equal(banner.kids[0].img.name,'chosen file');
  s.click(banner); assert(s.ctl.child,'editor reopens after saving'); s.click(s.find('Cancel'));
  s.click(banner); assert(s.ctl.child,'editor reopens after cancellation'); s.ctl.child.dismissViewControllerAnimated_completion_();
  s.advance(.3); s.click(banner); assert(s.ctl.child,'editor recovers after external dismissal'); s.click(s.find('Cancel'));
  const start=banner.kids[1].fg; s.advance(.2); assert.notDeepEqual(banner.kids[1].fg,start);
  s.front('test.app'); s.advance(.35); assert(banner.isHidden()); assert.equal(s.queue.size,1);
  s.front(null); s.advance(.35); assert(!banner.isHidden());
  s.lock(true); s.advance(.35); assert(banner.isHidden());
  s.lock(false); s.advance(.35); s.keys.set('vertical',40); s.keys.set('size',32); s.change();
  assert.equal(banner.kids[1].font.s,32); assert.equal(banner.frame()[1],102,'vertical offset preserves the same position in screen coordinates');
  s.toggle(false); assert(banner.isHidden());
  assert.deepEqual(s.logs,[]);
  const reload=simulate({resident,stored:s.stored}); reload.advance(.1); assert.equal(reload.root.kids.at(-1).kids[1].str,'Hello iPhone13,2');
}

// Fallback to root when firstIconListView is absent: hides on page 2
{
  const s=simulate({resident:true,withFirstPage:false});
  s.advance(.1);
  const banner=s.root.kids.at(-1);
  assert(!banner.isHidden(),'visible on first page');
  s.setPage(1); s.advance(.3); assert(banner.isHidden(),'hidden on second Home Screen page');
  s.setPage(0); s.advance(.3); assert(!banner.isHidden(),'back on first page');
}

// Atria replacement matches Atria’s position without inheriting its 3D transforms
for(const resident of [true,false]) {
  const s=simulate({resident,atria:true}); s.advance(.1); const banner=s.root.kids.at(-1);
  assert(banner && banner.parent===s.root && s.page.kids.length===1,'replacement sits outside the animated page');
  assert.equal(banner.frame()[0],28);
  const f=banner.frame().slice();
  s.scrolling(true); s.page.setFrame_([132,48,390,700]); s.advance(.3);
  assert(banner.isHidden() && s.original.isHidden(),'no greeting flashes or follows the 3D swipe');
  assert.deepEqual(banner.frame(),f,'do not remeasure against the moving page');
  s.scrolling(false,true); s.advance(.3); assert(banner.isHidden(),'deceleration is still a transition');
  s.scrolling(false); s.setPage(1); s.advance(.3); assert(banner.isHidden(),'first page only even with Atria');
  s.page.setFrame_([12,18,390,700]); s.setPage(0); s.advance(.3); assert(!banner.isHidden() && s.original.isHidden());
  assert(s.original.isHidden()); assert(!s.other.isHidden(),'do not affect the greeting outside the Home Screen tree');
  s.original.setHidden_(false); s.advance(.35); assert(s.original.isHidden(),'Atria redraw does not leave two greetings');
  s.page.setHidden_(true); s.change(); assert(!s.original.isHidden());
  s.page.setHidden_(false); s.change(); assert(s.original.isHidden());
  s.switcher(true,2); s.advance(.3); assert(!s.original.isHidden() && banner.isHidden());
  s.switcher(false,1); s.advance(.3); assert(s.original.isHidden() && !banner.isHidden());
  s.toggle(false); assert(!s.original.isHidden() && banner.isHidden());
  if (!resident) assert(s.cleanup.some(x=>x[0]===s.original && x[1]==='setHidden:' && x[2]===0));
  assert.deepEqual(s.logs,[]);
}
console.log('WelcomeLabel: SpringBoard-only, first-page scoping, App Switcher hiding, larger size, editor, RGB and GitHub button OK');
