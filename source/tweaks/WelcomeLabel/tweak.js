// WelcomeLabel 1.0 — independent JinSB implementation of Atria's welcome label idea.
(() => {
  const bundleCls = cls('NSBundle');
  const mainBundle = bundleCls && typeof bundleCls.call === 'function' && bundleCls.call('respondsToSelector:', 'mainBundle') && bundleCls.mainBundle();
  const bundleId = mainBundle && typeof mainBundle.call === 'function' && mainBundle.call('respondsToSelector:', 'bundleIdentifier')
    ? String(mainBundle.bundleIdentifier() || '') : '';
  if (bundleId && bundleId !== 'com.apple.springboard') return;

  const ID = 'com.vityaig1.welcomelabel';
  const ART = /* WELCOME_ART */ {};
  const DEFAULT = '%GREETING%  ·  %IOS%';
  const WHITE = '#FFFFFF', ACTION = 'welcomeLabelPressed:';
  const SYMBOLS = {
    GREETING: 'Time-of-day greeting based on your local timezone',
    IOS: 'Your installed iOS version',
    TIME: 'Current local time',
    DATE: 'Current local date',
    DAY: 'Day of the week',
    TIMEZONE: 'Current timezone abbreviation',
    DEVICE: 'Device model identifier'
  };
  const TOKENS = Object.keys(SYMBOLS);
  const HELP = TOKENS.map(key => `%${key}% — ${SYMBOLS[key]}`).join('\n\n');
  const presets = [
    '#FFFFFF','#F7E7CE','#FF5D77','#FF9B5B','#FFD966','#56D6AB',
    '#4ADEDE','#69B7FF','#6E7BFF','#BB8CFF','#FF7AD9','#222436'
  ];
  const WEIGHTS = { Regular: 0, Medium: 0.23, Semibold: 0.3, Bold: 0.4 };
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
  const first = a => Array.isArray(a) ? a[0] : a && has(a,'count') && Number(a.count()) > 0 ? a.objectAtIndex_(0) : null;
  const toList = (a, cap=40) => {
    if (Array.isArray(a)) return a.slice(0,cap);
    const out=[];
    if (a && has(a,'count') && has(a,'objectAtIndex:')) {
      for (let i=0, n=Math.min(cap,Number(a.count())); i<n; i++) out.push(a.objectAtIndex_(i));
    }
    return out;
  };
  const clamp = (x,a,b) => Math.max(a,Math.min(x,b));
  const numPref = (k, fallback, lo, hi) => {
    const raw = pref(k);
    if (raw === null || raw === undefined || raw === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? clamp(n, lo, hi) : fallback;
  };
  const boolPref = (k, fallback) => {
    const raw = pref(k);
    if (raw === null || raw === undefined || raw === '') return fallback;
    if (typeof raw === 'boolean') return raw;
    return !/^(false|0|no|off)$/i.test(String(raw));
  };
  const strPref = (k, fallback) => {
    const raw = pref(k);
    return raw === null || raw === undefined || raw === '' ? fallback : String(raw);
  };
  const UIColor = () => cls('UIColor');
  const homeApp = () => cls('UIApplication').sharedApplication();
  let enabled = true, host, banner, badge, title, editor, picker, replaced, watchedOriginal;
  let renderedKey='', renderedAt=-Infinity, displayedText='';
  let asset, savedImage, imageLoaded = false, preview, lastText = '', lastColor = '', lastFontKey = '', lastShadow = null, hueTimer;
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
  let style, measuredKey='', measuredWidth=0;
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
    return loadStyle().text;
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
  function color(s, alpha=1) {
    const key = alpha===1 ? s : s+':'+alpha;
    if (!fixedColors.has(key)) {
      if (fixedColors.size >= 48) fixedColors.clear();
      fixedColors.set(key, UIColor().colorWithRed_green_blue_alpha_(parseInt(s.slice(1,3),16)/255,parseInt(s.slice(3,5),16)/255,parseInt(s.slice(5,7),16)/255,alpha));
    }
    return fixedColors.get(key);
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
  function resolved(tpl) {
    const clock = cls('NSDate').date(), zone = cls('NSTimeZone').localTimeZone();
    const zoneKey = String(zone.name()) + ':' + zone.secondsFromGMTForDate_(clock);
    const f = pattern => String(formatter(pattern,zone,zoneKey).stringFromDate_(clock));
    const u = cls('UIDevice').currentDevice();
    return expand(tpl,{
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
  function round(v, radius, clip=false) {
    if (v && has(v,'layer') && has(v.layer(),'setCornerRadius:')) v.layer().setCornerRadius_(radius);
    if (clip && has(v,'setClipsToBounds:')) v.setClipsToBounds_(true);
    return v;
  }
  function button(frame, caption, handler, group, symbol, a11y) {
    const b = cls('UIButton').buttonWithType_(1);
    b.setFrame_(frame);
    if (symbol) b.setImage_forState_(cls('UIImage').systemImageNamed_(symbol),0);
    if (caption) b.setTitle_forState_(caption,0);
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
  function shared(name) {
    const c = cls(name);
    if (!c) return null;
    if (has(c,'sharedInstanceIfExists')) return c.sharedInstanceIfExists();
    if (has(c,'sharedInstance')) return c.sharedInstance();
    return null;
  }
  function switcherActive(scene) {
    const checks = [
      shared('SBMainSwitcherControllerCoordinator'),
      shared('SBMainSwitcherViewController'),
      has(scene,'switcherController') && scene.switcherController()
    ];
    for (const sw of checks) {
      if (!sw) continue;
      if (has(sw,'isAnySwitcherVisible') && sw.isAnySwitcherVisible()) return true;
      if (has(sw,'isMainSwitcherVisible') && sw.isMainSwitcherVisible()) return true;
      if (has(sw,'isAppSwitcherShowing') && sw.isAppSwitcherShowing()) return true;
      if (has(sw,'unlockedEnvironmentMode')) {
        const mode = Number(sw.unlockedEnvironmentMode());
        if (Number.isFinite(mode) && mode !== 1) return true;
      }
    }
    return false;
  }
  function home() {
    const a=homeApp(), can=has(a,'accessibilityFrontMostApplication');
    const front=can && a.accessibilityFrontMostApplication();
    if (front && (!has(front,'bundleIdentifier') || String(front.bundleIdentifier())!=='com.apple.springboard')) return null;
    const lm=shared('SBLockScreenManager');
    if (has(lm,'isUILocked') && lm.isUILocked()) return null;
    const cs=shared('SBCoverSheetPresentationManager');
    if (has(cs,'isVisible') && cs.isVisible()) return null;
    const cc=shared('SBControlCenterController');
    if (has(cc,'isVisible') && cc.isVisible()) return null;
    const wm=has(a,'windowSceneManager') && a.windowSceneManager();
    const s=has(wm,'embeddedDisplayWindowScene') && wm.embeddedDisplayWindowScene();
    if (switcherActive(s)) return null;
    const ic=shared('SBIconController');
    if (has(ic,'hasOpenFolder') && ic.hasOpenFolder()) return null;
    if (has(ic,'isOverlayTodayViewVisible') && ic.isOverlayTodayViewVisible()) return null;
    if (has(ic,'isAppLibraryVisible') && ic.isAppLibraryVisible()) return null;
    const h=has(s,'homeScreenController') && s.homeScreenController();
    const ctl=has(h,'homeScreenViewController') && h.homeScreenViewController();
    const root=has(ctl,'viewIfLoaded') && ctl.viewIfLoaded();
    return root && !root.isHidden() && root.window() ? {ctl,root,ic} : null;
  }
  function onPage(view,root) {
    if (same(view,root)) return true;
    for (let v=view.superview(), i=0; v && i<32; i++, v=v.superview()) {
      if (v.isHidden()) return false;
      if (same(v,root)) return true;
    }
    return false;
  }
  function rootFolderView(h) {
    const sources = [
      h.ctl,
      has(h.ctl,'iconManager') && h.ctl.iconManager(),
      h.ic,
      has(h.ic,'iconManager') && h.ic.iconManager()
    ];
    for (const src of sources) {
      if (!src) continue;
      const rfc = has(src,'rootFolderController') && src.rootFolderController();
      const fv = has(rfc,'rootFolderView') && rfc.rootFolderView();
      if (fv && onPage(fv,h.root)) return fv;
    }
    if (typeof views==='function' && cls('SBRootFolderView')) {
      for (const fv of toList(views('SBRootFolderView'),10)) {
        if (fv && !fv.isHidden() && onPage(fv,h.root)) return fv;
      }
    }
    return null;
  }
  function pageIsMoving(fv) {
    if (has(fv,'isScrolling') && fv.isScrolling()) return true;
    const scroll=has(fv,'scrollView') && fv.scrollView();
    return !!(scroll && ((has(scroll,'isDragging') && scroll.isDragging()) ||
      (has(scroll,'isDecelerating') && scroll.isDecelerating()) ||
      (has(scroll,'isScrollAnimating') && scroll.isScrollAnimating())));
  }
  function isDockList(v) {
    if (!v) return false;
    if (has(v,'iconLocation')) {
      const loc = String(v.iconLocation() || '');
      if (loc && loc !== 'SBIconLocationRoot') return true;
    }
    for (const name of ['SBDockIconListView','SBFloatingDockIconListView','SBDockView']) {
      const c = cls(name);
      if (c && has(v,'isKindOfClass:') && v.isKindOfClass_(c)) return true;
    }
    return false;
  }
  function firstPageHost(h, atriaTarget, fv) {
    if (atriaTarget && atriaTarget.view) {
      const parent = atriaTarget.view.superview();
      if (parent && !same(parent,h.root) && !parent.isHidden() && onPage(parent,h.root)) {
        return {container:parent, isPage:true, fv};
      }
    }
    if (fv) {
      const page = (has(fv,'firstIconListView') && fv.firstIconListView()) || first(has(fv,'iconListViews') && fv.iconListViews());
      if (page && !page.isHidden() && onPage(page,h.root)) return {container:page, isPage:true, fv};
    }
    if (typeof views==='function' && cls('SBIconListView')) {
      let best=null;
      for (const lv of toList(views('SBIconListView'),24)) {
        if (!lv || lv.isHidden() || isDockList(lv) || !onPage(lv,h.root)) continue;
        const f = has(lv,'frame') ? lv.frame() : null;
        if (!rect(f) || f[2] < 200 || f[3] < 200) continue;
        if (!best || f[0] < best.x) best = {view:lv, x:f[0]};
      }
      if (best) return {container:best.view, isPage:true, fv};
    }
    return {container:h.root, isPage:false, fv};
  }
  function createBanner(container) {
    if (!banner) {
      banner=actions ? button([0,0,140,46],null,openEditor,route,null,'Edit WelcomeLabel') : cls('UIView').alloc().initWithFrame_([0,0,140,46]);
      if (!actions) banner.setUserInteractionEnabled_(false);
      badge=picture([4,5,36,36], currentImage());
      title=label([50,0,90,46],26,.4);
      title.setAdjustsFontSizeToFitWidth_(true); title.setMinimumScaleFactor_(.62);
      title.setIsAccessibilityElement_(false);
      if (has(title.layer(),'setShadowOpacity:')) {
        title.layer().setShadowOpacity_(.65); title.layer().setShadowRadius_(2.5); title.layer().setShadowOffset_([0,1]);
      }
      banner.addSubview_(badge); banner.addSubview_(title);
      whenGone(banner,'setHidden:',1);
    }
    if (!same(host,container) || !same(banner.superview(),container)) {
      banner.removeFromSuperview();
      container.addSubview_(banner);
      if (has(container,'bringSubviewToFront:')) container.bringSubviewToFront_(banner);
      host=container;
    }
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

  }
  function restoreOriginal() {
    const current=replaced; replaced=null;
    if (current && has(current.view,'setHidden:') && current.view.isHidden()) current.view.setHidden_(current.hidden);
  }
  function originalAt(root,w) {
    const candidates=typeof views==='function' && cls('ARIWelcomeLabelView') ? views('ARIWelcomeLabelView') : [];
    const known=replaced && replaced.view;
    const all=known ? [known] : [];
    all.push(...toList(candidates,40));
    let best=null;
    for (const view of all) {
      if (!view || !has(view,'convertRect:toView:') || !has(view,'setHidden:') || (!same(view,known) && view.isHidden()) || !onPage(view,root)) continue;
      const f=view.convertRect_toView_(view.bounds(),root);
      if (!rect(f) || f[0]+f[2] < 12 || f[0] > w-52 || f[1] < 0 || f[1] > 240) continue;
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
  function hide(keepAtria=false) {
    if (banner && !banner.isHidden()) banner.setHidden_(true);
    if (!keepAtria) restoreOriginal();
    clockState();
  }
  function update() {
    const h=enabled && home();
    if (!h) { hide(); return; }
    const rootW=Number(h.root.bounds()[2]);
    if (!Number.isFinite(rootW) || rootW<105) { hide(); return; }
    const fv=rootFolderView(h);
    const keepAtria=()=>!!(replaced && onPage(replaced.view,h.root));
    if (pageIsMoving(fv)) { hide(keepAtria()); return; }
    const pageIdx=has(fv,'currentPageIndex') ? Number(fv.currentPageIndex()) : NaN;
    const firstIdx=has(fv,'firstIconPageIndex') ? Number(fv.firstIconPageIndex()) : 0;
    const indexed=Number.isFinite(pageIdx) && Number.isFinite(firstIdx);
    if (indexed && pageIdx!==firstIdx) { hide(keepAtria()); return; }
    const target=originalAt(h.root,rootW);
    const page=firstPageHost(h,target,fv);
    // Keep the label outside the page that transition effects twist or resize.
    // Without a verified page index, leave it in the page rather than leaking onto other pages.
    createBanner(indexed ? h.root : page.container);
    const textSize = numPref('size', 26, 16, 40);
    const imgSize = numPref('iconSize', 36, 20, 56);
    const weightName = strPref('weight', 'Bold');
    const weight = Object.prototype.hasOwnProperty.call(WEIGHTS, weightName) ? WEIGHTS[weightName] : 0.4;
    const align = strPref('align', 'Left');
    const shadowOn = boolPref('shadow', true);
    const vOff = numPref('vertical', 0, -30, 140);
    const hOff = numPref('horizontal', 0, -40, 80);

    const fontKey = textSize + ':' + weight;
    if (fontKey !== lastFontKey) {
      title.setFont_(cls('UIFont').systemFontOfSize_weight_(textSize, weight));
      lastFontKey = fontKey;
    }
    if (shadowOn !== lastShadow && has(title.layer(),'setShadowOpacity:')) {
      title.layer().setShadowOpacity_(shadowOn ? .65 : 0);
      lastShadow = shadowOn;
    }
    const key=template(), minute=Math.floor(Date.now()/60000);
    if (key!==renderedKey || minute!==renderedAt) { displayedText=resolved(key); renderedKey=key; renderedAt=minute; }
    if (lastText!==displayedText) { title.setText_(displayedText); banner.setAccessibilityLabel_(actions ? 'Edit WelcomeLabel: '+displayedText : displayedText); lastText=displayedText; }

    const outside=!same(host,page.container);
    const cw=Number(host.bounds()[2]) || rootW;
    const height=Math.max(imgSize + 10, Math.round(textSize * 1.48));
    const inset=h.root.safeAreaInsets(), safeTop=Number(inset[0]) || 0;
    const gap = 10, pad = 4;
    const maxW = Math.max(90, cw - 16);
    const availableWidth=maxW-imgSize-gap-pad*2;
    const measure=JSON.stringify([lastText,fontKey,availableWidth,height]);
    if (measure!==measuredKey) {
      measuredWidth=Number(title.sizeThatFits_([availableWidth,height])[0]) || availableWidth; measuredKey=measure;
    }
    const width=clamp(Math.ceil(measuredWidth) + imgSize + gap + pad*2 + 6, 90, maxW);

    let x, y;
    if (target) {
      const rel = outside ? target.f : same(target.view.superview(),host) && has(target.view,'frame')
        ? target.view.frame() : target.view.convertRect_toView_(target.view.bounds(),host);
      const baseX = align === 'Center' ? (cw - width)/2 : align === 'Right' ? cw - width - 16 : rel[0];
      x = clamp(baseX + hOff, 4, Math.max(4, cw - width - 4));
      y = rel[1] + (rel[3] - height)/2 + vOff;
    } else {
      let originInRootY = 0;
      if (page.isPage && has(page.container,'convertRect:toView:')) {
        const conv = page.container.convertRect_toView_([0,0,1,1], h.root);
        if (Array.isArray(conv) && Number.isFinite(conv[1])) originInRootY = conv[1];
      }
      const baseY = page.isPage ? Math.max(8, (safeTop + 14) - originInRootY) + (outside ? originInRootY : 0) : safeTop + 26;
      const baseX = align === 'Center' ? (cw - width)/2 : align === 'Right' ? cw - width - 16 : 16;
      x = clamp(baseX + hOff, 4, Math.max(4, cw - width - 4));
      y = baseY + vOff;
    }

    const frame=[x,y,width,height];
    const badgeFrame=[pad, (height - imgSize)/2, imgSize, imgSize];
    const titleFrame=[pad + imgSize + gap, 0, Math.max(20, width - imgSize - gap - pad*2), height];
    const fits=(v,f)=>v.frame().every((n,i)=>Math.abs(n-f[i])<.5);
    if (!fits(banner,frame)) banner.setFrame_(frame);
    if (!fits(badge,badgeFrame)) badge.setFrame_(badgeFrame);
    if (!fits(title,titleFrame)) title.setFrame_(titleFrame);
    replaceOriginal(target && target.view);
    if (banner.isHidden()) banner.setHidden_(false);
    if (!loadStyle().rainbow) {
      const c=loadStyle().color;
      if (c!==lastColor) { title.setTextColor_(color(c)); lastColor=c; }
    }
    clockState();
  }
  function alert(ctl,heading,message) {
    if (!ctl || ctl.presentedViewController()) return;
    const a=cls('UIAlertController').alertControllerWithTitle_message_preferredStyle_(heading,message,1);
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
  function laid(view,text,frame,size=15,weight=0) {
    const l=label(frame,size,weight); l.setText_(text); l.setTextColor_(UIColor().labelColor()); view.addSubview_(l); return l;
  }
  function card(view,frame,bg,radius=14) {
    const box=cls('UIView').alloc().initWithFrame_(frame);
    box.setBackgroundColor_(bg || UIColor().secondarySystemBackgroundColor());
    round(box,radius,true); view.addSubview_(box); return box;
  }
  function editorButton(v,frame,text,fn,symbol,a11y,bg,radius=10) {
    const b=button(frame,text,fn,editorActions,symbol,a11y);
    if (bg) { b.setBackgroundColor_(bg); round(b,radius,true); }
    v.addSubview_(b); return b;
  }
  function openEditor() {
    const h=home();
    if (!h) return;
    if (editor) {
      if (editor.opening || editor.ctl.presentingViewController()) return;
      clearEditor();
    }
    if (h.ctl.presentedViewController()) return;
    const st=loadStyle();
    const ctl=cls('UIViewController').alloc().init();
    ctl.setModalPresentationStyle_(0); ctl.setModalInPresentation_(true);
    editor={ctl,view:ctl.view(),text:st.text,color:st.color,rainbow:st.rainbow, image:currentImage(),imageChanged:false,opening:true};
    editor.view.setBackgroundColor_(UIColor().systemBackgroundColor());
    editor.view.setAccessibilityViewIsModal_(true);
    const draft=editor;
    try {
      renderEditor('text');
      h.ctl.presentViewController_animated_completion_(ctl,true,null);
      after(.25,()=>safe(()=> {
        if (editor!==draft) return;
        draft.opening=false;
        if (!ctl.presentingViewController()) clearEditor();
        else if (draft.mode==='text') { rememberDraft(); renderEditor('text'); }
      }));
    } catch (e) { clearEditor(); throw e; }
  }
  function clearEditor() {
    editor=null; preview=null; picker=null; editorActions=[]; clockState();
  }
  function dismissEditor() {
    if (!editor) return;
    const {ctl,view}=editor;
    clearEditor();
    try { view.endEditing_(true); }
    finally { if (ctl.presentingViewController()) ctl.dismissViewControllerAnimated_completion_(false,null); }
  }
  function rememberDraft() {
    if (editor.field) editor.text=String(editor.field.text() || '').trim().slice(0,160);
    editor.view.endEditing_(true);
  }
  function showHelp() { rememberDraft(); alert(editor.ctl,'Template variables',HELP+'\n\nLive example:\n'+resolved(DEFAULT)); }
  function showPanel(mode) { rememberDraft(); renderEditor(mode); }
  function save() {
    rememberDraft();
    const data={text:editor.text || DEFAULT,color:editor.color,rainbow:editor.rainbow};
    if (!safe(()=>saveStyle(data))) { alert(editor.ctl,'Could not save label','Your draft is still here. Try Save again.'); return; }
    if (!safe(()=>storeImage(editor))) {
      safe(update);
      alert(editor.ctl,'Text saved','The image could not be saved. Choose a smaller PNG or JPEG, or tap Cancel to keep the saved text.');
      return;
    }
    dismissEditor(); safe(update);
  }
  function renderPreview(panel, d, w, y) {
    const box = card(panel, [0,y,w,68], color('#1A1D2B'), 16);
    const img = picture([14,17,34,34], d.image);
    round(img, 8, false);
    box.addSubview_(img);
    const pv = laid(box, resolved(d.text || DEFAULT), [58,10,w-72,48], 22, .4);
    pv.setAdjustsFontSizeToFitWidth_(true); pv.setMinimumScaleFactor_(.6);
    pv.setTextColor_(d.rainbow ? hue(Date.now()) : color(d.color));
    preview = pv;
  }
  function renderEditor(mode) {
    if (!editor) return;
    const d=editor,v=d.view;
    if (d.panel) d.panel.removeFromSuperview();
    d.field=null; d.mode=mode; preview=null; editorActions=[];
    const available=Number(v.bounds()[2]) || 360;
    const w=clamp(available-32,260,480);
    const shift=Math.max(10,(available-w)/2), top=Math.max(16,Number(v.safeAreaInsets()[0]) || 0);
    const panel=cls('UIView').alloc().initWithFrame_([shift,top+10,w,476]);
    d.panel=panel; v.addSubview_(panel);

    laid(panel,'WelcomeLabel',[0,0,w-146,38],26,.4);
    editorButton(panel,[w-142,2,66,34],'Cancel',dismissEditor,null,'Cancel',UIColor().secondarySystemBackgroundColor(),10);
    const saveBtn=editorButton(panel,[w-70,2,70,34],'Save',save,null,'Save',color('#0A84FF'),10);
    saveBtn.setTintColor_(color(WHITE));

    if (mode==='text') {
      renderPreview(panel, d, w, 48);

      laid(panel,'LABEL TEXT',[2,126,w,18],12,.3).setTextColor_(UIColor().secondaryLabelColor());
      const bar=card(panel,[0,148,w,60],UIColor().secondarySystemBackgroundColor(),14);
      const icon=editorButton(bar,[8,8,44,44],null,()=>showPanel('image'),null,'Change leading image',color('#2C3144',.25),10);
      icon.addSubview_(picture([4,4,36,36],d.image));
      d.field=input([58,8,w-154,44],d.text,DEFAULT); bar.addSubview_(d.field);
      const palette=editorButton(bar,[w-92,8,40,44],null,()=>showPanel('color'),'paintpalette.fill','Text color');
      palette.setTintColor_(d.rainbow ? hue(Date.now()) : d.color===WHITE ? UIColor().labelColor() : color(d.color));
      editorButton(bar,[w-48,8,40,44],null,showHelp,'questionmark.circle.fill','What are the template variables?');

      laid(panel,'QUICK TOKENS',[2,220,w,18],12,.3).setTextColor_(UIColor().secondaryLabelColor());
      const rows=[['%GREETING%','%IOS%','%TIME%','%DATE%'],['%DAY%','%TIMEZONE%','%DEVICE%']];
      rows.forEach((items, rowIdx)=> {
        const gap=8, chipW=(w - gap*(items.length-1))/items.length, cy=242 + rowIdx*44;
        items.forEach((tok, idx)=> {
          const b=editorButton(panel,[idx*(chipW+gap),cy,chipW,36],tok,()=> {
            rememberDraft();
            d.text=(d.text ? d.text+' ' : '')+tok;
            d.text=d.text.slice(0,160);
            renderEditor('text');
          },null,'Insert '+tok,UIColor().secondarySystemBackgroundColor(),10);
          b.setTintColor_(UIColor().labelColor());
        });
      });

      editorButton(panel,[0,342,w,42],'Reset to Default',()=> {
        d.text=DEFAULT; d.color=WHITE; d.rainbow=false; renderEditor('text');
      },'arrow.counterclockwise','Reset to Default',UIColor().secondarySystemBackgroundColor(),12);

      const star=editorButton(panel,[0,396,w,46],'  Star VityaRepo on GitHub',openRepo,'star.fill','Star VityaRepo on GitHub',color('#E07C36'),12);
      star.setTintColor_(color(WHITE));
    } else if (mode==='color') {
      renderPreview(panel, d, w, 48);

      laid(panel,'TEXT COLOR',[2,126,w,18],12,.3).setTextColor_(UIColor().secondaryLabelColor());
      const rgbBtn=editorButton(panel,[0,148,w,44],d.rainbow ? '  RGB: On' : '  RGB: Off',()=>{
        d.color=hex(box.text()) || d.color; d.rainbow=!d.rainbow; d.view.endEditing_(true); renderEditor('color');
      },'sparkles','RGB: '+(d.rainbow?'On':'Off'),d.rainbow ? color('#5E5CE6') : UIColor().secondarySystemBackgroundColor(),12);
      if (d.rainbow) rgbBtn.setTintColor_(color(WHITE));

      const cols=6, gap=8, sw=(w - gap*(cols-1))/cols;
      presets.forEach((c,i)=> {
        const col=i%cols, row=Math.floor(i/cols);
        const b=editorButton(panel,[col*(sw+gap),204+row*50,sw,42],null,()=>{
          d.color=c; d.rainbow=false; d.view.endEditing_(true); renderEditor('color');
        },'circle.fill',c,c===WHITE ? color('#3D4058') : UIColor().secondarySystemBackgroundColor(),10);
        b.setTintColor_(color(c));
      });

      const box=input([0,312,w-96,44],d.color,'#FFFFFF'); panel.addSubview_(box);
      const doneBtn=editorButton(panel,[w-88,312,88,44],'Done',()=>{
        const c=hex(box.text());
        if (!c) { d.view.endEditing_(true); alert(d.ctl,'Invalid color','Enter a hex color, for example #FF9B5B.'); return; }
        if (c!==d.color) d.rainbow=false;
        d.color=c; d.view.endEditing_(true); renderEditor('text');
      },null,'Done',color('#0A84FF'),10);
      doneBtn.setTintColor_(color(WHITE));

      editorButton(panel,[0,368,w,42],'Back',()=>renderEditor('text'),null,'Back',UIColor().secondarySystemBackgroundColor(),12);
    } else {
      laid(panel,'LEADING IMAGE',[2,52,w,18],12,.3).setTextColor_(UIColor().secondaryLabelColor());
      const previewBox=card(panel,[0,76,w,106],UIColor().secondarySystemBackgroundColor(),16);
      const bigImg=picture([(w-76)/2,15,76,76],d.image);
      round(bigImg,14,false);
      previewBox.addSubview_(bigImg);

      let by=196;
      if (actions && cls('UIDocumentPickerViewController')) {
        editorButton(panel,[0,by,w,44],'  Choose from Files',chooseFile,'folder.fill','Choose from Files',UIColor().secondarySystemBackgroundColor(),12);
        by+=54;
      }
      editorButton(panel,[0,by,w,44],'  Paste Image',pasteImage,'doc.on.clipboard.fill','Paste Image',UIColor().secondarySystemBackgroundColor(),12);
      by+=54;
      editorButton(panel,[0,by,w,44],'  Restore Tilcayo',()=>{
        d.image=standardImage(); d.imageData=null; d.imageChanged=true; renderEditor('text');
      },'arrow.counterclockwise','Restore Tilcayo',UIColor().secondarySystemBackgroundColor(),12);
      by+=58;
      editorButton(panel,[0,by,w,42],'Back',()=>renderEditor('text'),null,'Back',UIColor().secondarySystemBackgroundColor(),12);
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
  every(.25,()=> { if (enabled) refresh(); });
  after(.02,refresh);
})();
