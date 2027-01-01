// WelcomeLabel 1.0 — independent JinSB implementation of Atria's greeting/template idea.
(() => {
  const ID = 'com.vityaig1.welcomelabel';
  const ART = /* WELCOME_ART */ {};
  const DEFAULT = '%GREETING%  ·  %IOS%';
  const WHITE = '#FFFFFF', ACTION = 'welcomeLabelPressed:';
  const SYMBOLS = {
    GREETING: 'A greeting for the current local time', IOS: 'Your installed iOS version',
    TIME: 'Local time', DATE: 'Local date', DAY: 'Day of the week',
    TIMEZONE: 'Current time zone', DEVICE: 'Device model'
  };
  const HELP = Object.keys(SYMBOLS).map(key => `%${key}% — ${SYMBOLS[key]}`).join('\n\n');
  const presets = ['#FFFFFF','#171725','#FF5D77','#FF9B5B','#FFD966','#56D6AB','#69B7FF','#BB8CFF'];
  const has = (o,s) => !!o && typeof o.call==='function' && !!o.call('respondsToSelector:',s);
  const same = (a,b) => !!a && !!b && (a === b || has(a,'isEqual:') && a.isEqual_(b));
  const rect = a => Array.isArray(a) && a.length === 4 && a.every(Number.isFinite) && a[2]>1 && a[3]>1;
  const repoURL = 'https://github.com/VityaIG1/VityaRepo';
  let openingRepo = false;
  function openRepo() {
    const workspace = cls('LSApplicationWorkspace');
    const ws = has(workspace,'defaultWorkspace') && workspace.defaultWorkspace();
    const urls = cls('NSURL');
    const url = has(urls,'URLWithString:') && urls.URLWithString_(repoURL);
    if (!url) return;
    if (has(ws,'openURL:') && ws.openURL_(url)) return;
    const sb = cls('UIApplication').sharedApplication();
    if (has(sb,'applicationOpenURL:')) sb.applicationOpenURL_(url);
  }
  function checkRepoSwitch() {
    if (openingRepo || typeof setPref !== 'function' || !/^(true|1|yes|on)$/i.test(String(pref('starRepo')))) return;
    openingRepo = true;
    try { setPref('starRepo',false); openRepo(); }
    finally { openingRepo = false; }
  }
  const first = a => Array.isArray(a) ? a[0] : a && Number(a.count()) > 0 ? a.objectAtIndex_(0) : null;
  const clamp = (x,a,b) => Math.max(a,Math.min(x,b));
  const UIColor = () => cls('UIColor');
  const homeApp = () => cls('UIApplication').sharedApplication();
  let enabled = true, host, banner, badge, title, editor, picker, replaced, watchedOriginal;
  let renderedKey='', renderedAt=-Infinity, displayedText='';
  let asset, savedImage, imageLoaded = false, preview, lastText = '', lastColor = '', hueTimer;
  let route = [], actions, errorText = '', editorActions = [];
  const hueColors = new Map(), formatters = new Map(), fixedColors = new Map();
  let nextTag = 0x574c3000;

  function safe(fn) {
    try { return fn(); } catch (e) { const msg = String(e); if (msg !== errorText) log('WelcomeLabel:', msg); errorText = msg; }
  }
  function greeting(h) {
    return h < 5 ? 'Good Night' : h < 12 ? 'Good Morning' : h < 13 ? 'Good Noon' : h < 18 ? 'Good Afternoon' : h < 22 ? 'Good Evening' : 'Good Night';
  }
  function expand(text, values) {
    return text.replace(/%([a-z]+)%/gi, (token, key) => Object.prototype.hasOwnProperty.call(values,key.toUpperCase()) ? values[key.toUpperCase()] : token);
  }
  function hex(s) {
    const match = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(s || '').trim());
    if (!match) return null;
    const v = match[1].toUpperCase();
    return '#' + (v.length === 3 ? [...v].map(x => x+x).join('') : v);
  }
  let style;
  function defaults() { return cls('NSUserDefaults').standardUserDefaults(); }
  function loadStyle() {
    if (style) return style;
    let raw={};
    safe(()=> { const s=defaults().stringForKey_(ID+'.style'); if (s) raw=JSON.parse(String(s)) || {}; });
    style={ text: typeof raw.text==='string' && raw.text.trim() ? raw.text.slice(0,160) : DEFAULT,
      color:hex(raw.color) || WHITE, rainbow:raw.rainbow===true };
    return style;
  }
  function template() {
    const text = !actions && pref('template');
    return typeof text==='string' && text.trim() ? text.slice(0,160) : loadStyle().text;
  }
  function saveStyle(data) {
    const d=defaults(), key=ID+'.style', encoded=JSON.stringify(data);
    d.setObject_forKey_(encoded,key);
    if (String(d.stringForKey_(key)) !== encoded) return false;
    if (has(d,'synchronize')) d.synchronize();
    style=data; renderedAt=-Infinity;
    return true;
  }
  function rgb(h) {
    const segment = (h - Math.floor(h))*6, x = 1 - Math.abs(segment%2-1);
    return [[1,x,0],[x,1,0],[0,1,x],[0,x,1],[x,0,1],[1,0,x]][Math.floor(segment)].map(c => .27 + .73*c);
  }
  function cycle(t) { return Math.floor(((t % 9000 + 9000) % 9000)/75); }
  function color(s) {
    if (!fixedColors.has(s)) {
      if (fixedColors.size >= 32) fixedColors.clear();
      fixedColors.set(s, UIColor().colorWithRed_green_blue_alpha_(parseInt(s.slice(1,3),16)/255,parseInt(s.slice(3,5),16)/255,parseInt(s.slice(5,7),16)/255,1));
    }
    return fixedColors.get(s);
  }
  function hue(t) {
    const j = cycle(t);
    if (!hueColors.has(j)) hueColors.set(j, UIColor().colorWithRed_green_blue_alpha_(...rgb(j/120),1));
    return hueColors.get(j);
  }
  function formatter(pattern,zone,zoneKey) {
    const key = zoneKey + ':' + pattern;
    if (!formatters.has(key)) {
      if (formatters.size >= 24) formatters.clear();
      const f = cls('NSDateFormatter').alloc().init();
      f.setLocale_(cls('NSLocale').localeWithLocaleIdentifier_('en_US_POSIX'));
      f.setTimeZone_(zone); f.setDateFormat_(pattern); formatters.set(key,f);
    }
    return formatters.get(key);
  }
  function resolved(template) {
    const clock = cls('NSDate').date(), zone = cls('NSTimeZone').localTimeZone();
    const zoneKey = String(zone.name()) + ':' + zone.secondsFromGMTForDate_(clock);
    const f = pattern => String(formatter(pattern,zone,zoneKey).stringFromDate_(clock));
    const u = cls('UIDevice').currentDevice();
    return expand(template,{
      GREETING:greeting(Number(f('H'))), IOS:'iOS ' + String(u.systemVersion()),
      TIME:f('h:mm a'), DATE:f('MMM d, yyyy'), DAY:f('EEEE'), TIMEZONE:f('zzz'),
      DEVICE:(typeof device !== 'undefined' && device.model) || String(u.model())
    });
  }
  function appSupport() {
    const fm = cls('NSFileManager').defaultManager();
    const base = first(fm.URLsForDirectory_inDomains_(14,1));
    if (!base) throw Error('Application Support is unavailable');
    const dir = base.URLByAppendingPathComponent_isDirectory_(ID,true);
    return {fm,dir,url:dir.URLByAppendingPathComponent_isDirectory_('badge.image',false)};
  }
  function decode(data) {
    if (!data || Number(data.length()) < 1 || Number(data.length()) > 8*1024*1024) return null;
    const img = cls('UIImage').imageWithData_(data);
    const size = img && img.size();
    return Array.isArray(size) && size.length === 2 && size.every(n=>Number.isFinite(n) && n > 0) && size[0]*size[1] <= 26000000 ? img : null;
  }
  function standardImage() {
    if (!asset && ART.badge) asset = decode(cls('NSData').alloc().initWithBase64EncodedString_options_(ART.badge,0));
    return asset || cls('UIImage').systemImageNamed_('sparkles');
  }
  function currentImage() {
    if (!imageLoaded) {
      imageLoaded = true;
      safe(() => { const {fm,url} = appSupport(); if (fm.fileExistsAtPath_(url.path())) savedImage = decode(cls('NSData').dataWithContentsOfURL_(url)); });
    }
    return savedImage || standardImage();
  }
  function storeImage(draft) {
    if (!draft.imageChanged) return true;
    const {fm,dir,url} = appSupport();
    if (draft.imageData) {
      if (!fm.createDirectoryAtURL_withIntermediateDirectories_attributes_error_(dir,true,null,null)) return false;
      if (!draft.imageData.writeToURL_atomically_(url,true)) return false;
    } else if (fm.fileExistsAtPath_(url.path()) && !fm.removeItemAtURL_error_(url,null)) return false;
    imageLoaded = true; savedImage = draft.imageData ? draft.image : null;
    if (badge) badge.setImage_(currentImage());
    return true;
  }
  function button(frame, caption, handler, group, symbol, a11y) {
    const b = cls('UIButton').buttonWithType_(1);
    b.setFrame_(frame);
    if (symbol) b.setImage_forState_(cls('UIImage').systemImageNamed_(symbol),0);
    else if (caption) b.setTitle_forState_(caption,0);
    if (a11y || caption) b.setAccessibilityLabel_(a11y || caption);
    const tag = ++nextTag;
    b.setTag_(tag); group.push({tag,b,handler});
    if (actions) b.addTarget_action_forControlEvents_(actions,ACTION,64);
    return b;
  }
  function dispatch(sender) {
    if (!enabled || !sender) return;
    const tag = Number(sender.tag());
    const item = editorActions.find(x=>x.tag===tag && same(x.b,sender)) || route.find(x=>x.tag===tag && same(x.b,sender));
    if (item) after(.001, () => { if (enabled && (editorActions.includes(item) || route.includes(item))) safe(item.handler); });
  }
  function setupActions() {
    if (typeof newClass === 'function') safe(() => {
      const actionClass = newClass('VIGWelcomeLabelActions','NSObject',{
        [ACTION]: ['v@:@', (self,orig,sender)=>after(.001,()=>safe(()=>dispatch(sender)))],
        'documentPicker:didPickDocumentsAtURLs:': ['v@:@@', (self,orig,p,urls)=>safe(()=>picked(p,first(urls)))],
        'documentPickerWasCancelled:': ['v@:@',(self,orig,p)=> { if (same(picker,p)) picker=null; }]
      });
      actions = actionClass.alloc().init();
    });
  }
  function label(frame,size,weight=0) {
    const l = cls('UILabel').alloc().initWithFrame_(frame);
    l.setFont_(cls('UIFont').systemFontOfSize_weight_(size,weight));
    l.setUserInteractionEnabled_(false); return l;
  }
  function picture(frame,img) {
    const v = cls('UIImageView').alloc().initWithFrame_(frame);
    v.setContentMode_(1); v.setUserInteractionEnabled_(false); v.setImage_(img); return v;
  }
  function home() {
    const a=homeApp(), can=has(a,'accessibilityFrontMostApplication');
    const front=can && a.accessibilityFrontMostApplication();
    if (front && (!has(front,'bundleIdentifier') || String(front.bundleIdentifier())!=='com.apple.springboard')) return null;
    const lock=cls('SBLockScreenManager');
    const lm=has(lock,'sharedInstance') && lock.sharedInstance();
    if (has(lm,'isUILocked') && lm.isUILocked()) return null;
    const wm=has(a,'windowSceneManager') && a.windowSceneManager();
    const s=has(wm,'embeddedDisplayWindowScene') && wm.embeddedDisplayWindowScene();
    const h=has(s,'homeScreenController') && s.homeScreenController();
    const ctl=has(h,'homeScreenViewController') && h.homeScreenViewController();
    const root=has(ctl,'viewIfLoaded') && ctl.viewIfLoaded();
    return root && !root.isHidden() && root.window() ? {ctl,root} : null;
  }
  function createBanner(root) {
    if (!banner) {
      banner=actions ? button([0,0,100,36],null,openEditor,route,null,'Edit WelcomeLabel') : cls('UIView').alloc().initWithFrame_([0,0,100,36]);
      if (!actions) banner.setUserInteractionEnabled_(false);
      badge=picture([4,4,28,28], currentImage());
      title=label([40,0,60,36],19,.25);
      title.setAdjustsFontSizeToFitWidth_(true); title.setMinimumScaleFactor_(.62);
      title.setIsAccessibilityElement_(false);
      if (has(title.layer(),'setShadowOpacity:')) {
        title.layer().setShadowOpacity_(.65); title.layer().setShadowRadius_(2); title.layer().setShadowOffset_([0,1]);
      }
      banner.addSubview_(badge); banner.addSubview_(title);
      whenGone(banner,'setHidden:',1);
    }
    if (!same(host,root) || !same(banner.superview(),root)) { banner.removeFromSuperview(); root.addSubview_(banner); host=root; }
  }
  function paintHue() {
    const now=Date.now();
    if (banner && !banner.isHidden() && loadStyle().rainbow) {
      const key='rgb'+cycle(now);
      if (key!==lastColor) { title.setTextColor_(hue(now)); lastColor=key; }
    }
    if (editor && preview && editor.rainbow) preview.setTextColor_(hue(now));
  }
  function clockState() {
    const active=(banner && !banner.isHidden() && loadStyle().rainbow) || (editor && preview && editor.rainbow);
    if (active && !hueTimer) hueTimer=every(.075,()=> safe(paintHue));
    if (!active && hueTimer) { hueTimer(); hueTimer=null; }
    if (active) paintHue();
  }
  function restoreOriginal() {
    const current=replaced; replaced=null;
    if (current && has(current.view,'setHidden:') && current.view.isHidden()) current.view.setHidden_(current.hidden);
  }
  function onPage(view,root) {
    for (let v=view.superview(), i=0; v && i<32; i++, v=v.superview()) {
      if (v.isHidden()) return false;
      if (same(v,root)) return true;
    }
    return false;
  }
  function originalAt(root,w) {
    const candidates=typeof views==='function' && cls('ARIWelcomeLabelView') ? views('ARIWelcomeLabelView') : [];
    const known=replaced && replaced.view;
    const all=known ? [known] : [];
    if (Array.isArray(candidates)) all.push(...candidates.slice(0,40));
    else if (has(candidates,'count') && has(candidates,'objectAtIndex:')) {
      for (let i=0, n=Math.min(40,Number(candidates.count())); i<n; i++) all.push(candidates.objectAtIndex_(i));
    }
    let best=null;
    for (const view of all) {
      if (!view || !has(view,'convertRect:toView:') || !has(view,'setHidden:') || (!same(view,known) && view.isHidden()) || !onPage(view,root)) continue;
      const f=view.convertRect_toView_(view.bounds(),root);
      if (!rect(f) || f[0]+f[2] < 12 || f[0] > w-52 || f[1] < 0 || f[1] > 220) continue;
      const score=Math.min(w,f[0]+f[2])-Math.max(0,f[0]);
      if (!best || score>best.score) best={view,f,score};
    }
    return best;
  }
  function replaceOriginal(target) {
    if (!same(replaced && replaced.view,target)) restoreOriginal();
    if (!target) return;
    if (!replaced) replaced={view:target,hidden:target.isHidden()};
    if (actions || same(watchedOriginal,target)) { if (!target.isHidden()) target.setHidden_(true); return; }
    if (typeof whenGone !== 'function') { replaced=null; return; }
    whenGone(target,'setHidden:',0); watchedOriginal=target;
    if (!target.isHidden()) target.setHidden_(true);
  }
  function hide() {
    if (banner && !banner.isHidden()) banner.setHidden_(true);
    restoreOriginal(); clockState();
  }
  function update() {
    const h=enabled && home();
    if (!h) { hide(); return; }
    createBanner(h.root);
    const key=template(), minute=Math.floor(Date.now()/60000);
    if (key!==renderedKey || minute!==renderedAt) { displayedText=resolved(key); renderedKey=key; renderedAt=minute; }
    if (lastText!==displayedText) { title.setText_(displayedText); banner.setAccessibilityLabel_(actions ? 'Edit WelcomeLabel: '+displayedText : displayedText); lastText=displayedText; }
    const w=Number(h.root.bounds()[2]);
    if (!Number.isFinite(w) || w<105) { hide(); return; }
    const inset=h.root.safeAreaInsets(), top=Number(inset[0]) || 0;
    const raw=pref('vertical'), n=raw==null || raw==='' ? 0 : Number(raw);
    const target=originalAt(h.root,w);
    const height=target ? clamp(target.f[3],28,54) : 36;
    const x=target ? clamp(target.f[0],4,w-95) : 14;
    const y=target ? target.f[1]+(target.f[3]-height)/2 : top+30+clamp(Number.isFinite(n)?n:0,0,126);
    const fit=title.sizeThatFits_([w-x-52,height]);
    const width=clamp(Math.ceil(Number(fit[0]) || w-x-52)+46,78,w-x-8);
    const frame=[x,y,width,height];
    if (!banner.frame().every((v,i)=>Math.abs(v-frame[i])<.5)) {
      banner.setFrame_(frame); title.setFrame_([40,0,width-42,height]); badge.setFrame_([4,(height-28)/2,28,28]);
    }
    replaceOriginal(target && target.view);
    if (banner.isHidden()) banner.setHidden_(false);
    if (!loadStyle().rainbow) {
      const c=loadStyle().color;
      if (c!==lastColor) { title.setTextColor_(color(c)); lastColor=c; }
    }
    clockState();
  }
  function alert(ctl,title,message) {
    if (!ctl || ctl.presentedViewController()) return;
    const a=cls('UIAlertController').alertControllerWithTitle_message_preferredStyle_(title,message,1);
    a.addAction_(cls('UIAlertAction').actionWithTitle_style_handler_('OK',0,null));
    ctl.presentViewController_animated_completion_(a,true,null);
  }
  function input(frame,text,hint) {
    const i=cls('UITextField').alloc().initWithFrame_(frame);
    i.setBorderStyle_(3); i.setFont_(cls('UIFont').systemFontOfSize_(15));
    i.setText_(text); i.setPlaceholder_(hint); i.setClearButtonMode_(1);
    i.setAutocorrectionType_(1); i.setAutocapitalizationType_(0);
    i.setSpellCheckingType_(1); i.setKeyboardAppearance_(0); return i;
  }
  function laid(view,text,frame,size=15) {
    const l=label(frame,size); l.setText_(text); l.setTextColor_(UIColor().labelColor()); view.addSubview_(l); return l;
  }
  function editorButton(v,frame,text,fn,symbol,a11y) {
    const b=button(frame,text,fn,editorActions,symbol,a11y); v.addSubview_(b); return b;
  }
  function openEditor() {
    const h=home();
    if (!h || editor || h.ctl.presentedViewController()) return;
    const style=loadStyle();
    const ctl=cls('UIViewController').alloc().init();
    ctl.setModalPresentationStyle_(1); ctl.setModalInPresentation_(true);
    editor={ctl,view:ctl.view(),text:style.text,color:style.color,rainbow:style.rainbow, image:currentImage(),imageChanged:false};
    editor.view.setBackgroundColor_(UIColor().systemBackgroundColor());
    editor.view.setAccessibilityViewIsModal_(true);
    h.ctl.presentViewController_animated_completion_(ctl,true,null);
    const draft=editor;
    after(.04,()=>safe(()=> { if (editor===draft) renderEditor('text'); }));
  }
  function dismissEditor() {
    if (!editor) return;
    const ctl=editor.ctl;
    editor.view.endEditing_(true); editor=null; preview=null; picker=null; editorActions=[];
    clockState(); if (ctl.presentingViewController()) ctl.dismissViewControllerAnimated_completion_(true,null);
  }
  function rememberDraft() {
    if (editor.field) editor.text=String(editor.field.text() || '').trim().slice(0,160);
    editor.view.endEditing_(true);
  }
  function showHelp() { rememberDraft(); alert(editor.ctl,'Template variables',HELP+'\n\nExample: %GREETING%  ·  %IOS%'); }
  function showPanel(mode) { rememberDraft(); renderEditor(mode); }
  function save() {
    rememberDraft();
    const data={text:editor.text || DEFAULT,color:editor.color,rainbow:editor.rainbow};
    if (!safe(()=>saveStyle(data))) { alert(editor.ctl,'Could not save greeting','Your draft is still here. Try Save again.'); return; }
    if (!safe(()=>storeImage(editor))) {
      safe(update);
      alert(editor.ctl,'Text saved','The image could not be saved. Choose a smaller PNG or JPEG, or tap Cancel to keep the saved text.');
      return;
    }
    dismissEditor(); safe(update);
  }
  function renderEditor(mode) {
    if (!editor) return;
    const d=editor,v=d.view;
    if (d.panel) d.panel.removeFromSuperview();
    d.field=null; d.mode=mode; preview=null; editorActions=[];
    const available=Number(v.bounds()[2]) || 360;
    const w=clamp(available-32,248,480);
    const shift=Math.max(10,(available-w)/2), top=Math.max(16,Number(v.safeAreaInsets()[0]) || 0);
    const panel=cls('UIView').alloc().initWithFrame_([shift,top+12,w,350]);
    d.panel=panel; v.addSubview_(panel);
    const heading=laid(panel,'WelcomeLabel',[0,0,w,36],27);
    heading.setFont_(cls('UIFont').systemFontOfSize_weight_(27,.4));
    if (mode==='text') {
      laid(panel,'HOME SCREEN TEXT',[0,44,w,22],12).setTextColor_(UIColor().secondaryLabelColor());
      const icon=editorButton(panel,[0,75,44,44],null,()=>showPanel('image'),null,'Change leading image');
      icon.addSubview_(picture([4,4,36,36],d.image));
      d.field=input([48,75,w-144,44],d.text,DEFAULT); panel.addSubview_(d.field);
      const palette=editorButton(panel,[w-92,75,44,44],null,()=>showPanel('color'),'paintpalette','Text color');
      palette.setTintColor_(d.rainbow ? hue(Date.now()) : d.color===WHITE ? UIColor().labelColor() : color(d.color));
      editorButton(panel,[w-44,75,44,44],null,showHelp,'questionmark.circle','What are the template variables?');
      laid(panel,'Preview',[0,133,w,24],13).setTextColor_(UIColor().secondaryLabelColor());
      const pv=laid(panel,resolved(d.text || DEFAULT),[0,161,w,42],18);
      pv.setBackgroundColor_(color('#202034')); pv.setTextAlignment_(1);
      pv.setAdjustsFontSizeToFitWidth_(true); pv.setMinimumScaleFactor_(.65);
      pv.setTextColor_(d.rainbow?hue(Date.now()):color(d.color)); preview=pv;
      editorButton(panel,[0,217,74,44],'Cancel',dismissEditor);
      editorButton(panel,[w-76,217,76,44],'Save',save);
      editorButton(panel,[0,270,w,44],'Star VityaRepo on GitHub',openRepo);
    } else if (mode==='color') {
      laid(panel,'TEXT COLOR',[0,44,w,22],12).setTextColor_(UIColor().secondaryLabelColor());
      const example=laid(panel,'WelcomeLabel',[0,70,w,46],21);
      example.setTextAlignment_(1); example.setBackgroundColor_(color('#202034'));
      example.setTextColor_(d.rainbow?hue(Date.now()):color(d.color)); preview=example;
      const box=input([0,128,w*.42,44],d.color,'#FFFFFF'); panel.addSubview_(box);
      editorButton(panel,[w*.43,128,w*.57,44],'RGB: '+(d.rainbow?'On':'Off'),()=>{
        d.color=hex(box.text()) || d.color; d.rainbow=!d.rainbow; d.view.endEditing_(true); renderEditor('color');
      });
      const side=w/8;
      presets.forEach((c,i)=> {
        const b=editorButton(panel,[i*side,180,side,44],null,()=>{
          d.color=c; d.rainbow=false; d.view.endEditing_(true); renderEditor('color');
        },'circle.fill',c);
        b.setTintColor_(color(c)); b.setBackgroundColor_(c===WHITE ? color('#42425B') : UIColor().secondarySystemBackgroundColor());
        b.layer().setCornerRadius_(8);
      });
      editorButton(panel,[w-88,236,88,44],'Done',()=>{
        const c=hex(box.text());
        if (!c) { d.view.endEditing_(true); alert(d.ctl,'Invalid color','Enter a hex color, for example #FF9B5B.'); return; }
        if (c!==d.color) d.rainbow=false;
        d.color=c; d.view.endEditing_(true); renderEditor('text');
      });
    } else {
      laid(panel,'LEADING IMAGE',[0,44,w,22],12).setTextColor_(UIColor().secondaryLabelColor());
      panel.addSubview_(picture([0,74,54,54],d.image));
      if (actions && cls('UIDocumentPickerViewController')) editorButton(panel,[64,71,w-64,44],'Choose from Files',chooseFile);
      editorButton(panel,[64,115,w-64,44],'Paste Image',pasteImage);
      editorButton(panel,[0,172,w,44],'Restore Tilcayo',()=>{
        d.image=standardImage(); d.imageData=null; d.imageChanged=true; renderEditor('text');
      });
      editorButton(panel,[0,224,72,44],'Back',()=>renderEditor('text'));
    }
    clockState();
  }
  function applyImage(data) {
    const image=decode(data);
    if (!image) return false;
    editor.image=image; editor.imageData=data; editor.imageChanged=true; renderEditor('text'); return true;
  }
  function pasteImage() {
    const pb=cls('UIPasteboard').generalPasteboard();
    for (const type of ['public.png','public.jpeg','public.heic','public.webp','public.tiff','public.image']) {
      if (applyImage(pb.dataForPasteboardType_(type))) return;
    }
    alert(editor.ctl,'No usable image','Copy an image in Photos or Files and try again. Use an image under 8 MB.');
  }
  function chooseFile() {
    if (picker || editor.ctl.presentedViewController()) return;
    const c=cls('UIDocumentPickerViewController');
    if (!actions || !has(c,'instancesRespondToSelector:') || !c.instancesRespondToSelector_('initWithDocumentTypes:inMode:')) {
      alert(editor.ctl,'File picker unavailable','Copy an image and use Paste Image.'); return;
    }
    picker=c.alloc().initWithDocumentTypes_inMode_(['public.image'],0);
    if (!picker) return;
    picker.setDelegate_(actions); picker.setAllowsMultipleSelection_(false);
    editor.ctl.presentViewController_animated_completion_(picker,true,null);
  }
  function picked(p,url) {
    if (!same(picker,p)) return;
    picker=null;
    if (!editor || !url || !url.isFileURL()) return;
    const draft=editor;
    let ok=false, scoped=false;
    try {
      scoped=has(url,'startAccessingSecurityScopedResource') && url.startAccessingSecurityScopedResource();
      const f=cls('NSFileManager').defaultManager().attributesOfItemAtPath_error_(url.path(),null);
      const size=Number(f && (f.NSFileSize || (has(f,'fileSize') && f.fileSize())));
      if (size>0 && size<=8*1024*1024) ok=applyImage(cls('NSData').dataWithContentsOfURL_(url));
    } catch (_) {
      ok=false;
    } finally { if (scoped) url.stopAccessingSecurityScopedResource(); }
    if (!ok) after(.55,()=>safe(()=> { if (editor===draft) alert(draft.ctl,'Could not import image','Choose a PNG or JPEG under 8 MB and 26 megapixels.'); }));
  }

  setupActions();
  function refresh() { try { update(); } catch (e) { safe(hide); safe(()=>{ throw e; }); } }
  onSwitch(on=>safe(()=> { enabled=!!on; if (!enabled) { hide(); dismissEditor(); } else refresh(); }));
  onPrefs(()=> { if (enabled) safe(checkRepoSwitch); refresh(); });
  every(.6,()=> { if (enabled) refresh(); });
  after(.02,refresh);
})();
