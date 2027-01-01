// AppResolution for jinsb, iOS 27: a size for an app, set from its Home Screen icon.
// The idea is from AppData by Fouad Raheb. This version is written from scratch.
const VERSION = "1.0";
const TYPE = "com.vityaig1.appresolution";
let on = true;
const app = () => cls("UIApplication").sharedApplication();
const has = (obj, sel) => !!obj && !!obj.call("respondsToSelector:", sel);
const home = () => app().windowSceneManager().embeddedDisplayWindowScene().homeScreenController().homeScreenViewController();
const running = id => { const a = find(id), state = a && a.processState(); return !!state && !!state.isRunning(); };

// ---- alerts ----
// A script can't give an alert button a block. The buttons have none, and iOS's own method says which one was tapped.
let shown = null;                                             // { alert, hash, buttons: [[title, fn]] }
function ask(title, message, buttons, setup) {
  const alert = cls("UIAlertController").call("alertControllerWithTitle:message:preferredStyle:", title, message, 1);
  if (setup) setup(alert);
  for (const [label, , style] of buttons) alert.addAction_(cls("UIAlertAction").call("actionWithTitle:style:handler:", label, style || 0, null));
  shown = { alert, hash: String(alert.hash()), buttons };
  home().call("presentViewController:animated:completion:", alert, true, null);
}
hook("UIAlertController", "_invokeHandlersForAction:", (self, orig, action) => {
  orig();
  if (!shown || !action || String(self.hash()) !== shown.hash) return;
  const { alert, buttons } = shown, title = String(action.title());
  shown = null;
  const button = buttons.find(b => b[0] === title);
  if (button && button[1]) after(0.35, () => safely(() => button[1](alert)));      // the alert is gone by then
});
function safely(fn) { try { fn(); } catch (e) { log("AppResolution:", String(e)); } }
const tell = (title, message) => ask(title, message, [["OK"]]);
const find = id => cls("SBApplicationController").sharedInstance().applicationWithBundleIdentifier_(id);
let front = null;                                             // the app on the screen, null on the Home Screen
hook("SpringBoard", "frontDisplayDidChange:", (self, orig, display) => {
  orig();
  front = has(display, "bundleIdentifier") ? String(display.bundleIdentifier()) : null;
});
// UIApplication's openURL: hands an address to another process, which refuses the ones of Settings. This is
// SpringBoard's own way. (Its longer form takes more arguments than jinsb can send.)
function open(text, id) {
  app().applicationOpenURL_(cls("NSURL").URLWithString_(text));
  after(1.5, () => safely(() => {
    log("AppResolution: opened", text.split(":")[0], "for", id, "and in front is", front || "the Home Screen");
    if (!front) app().call("launchApplicationWithIdentifier:suspended:", id, false);      // at least the app itself
  }));
}

// ---- the actions ----
function editBadge(id, name) {
  const target = find(id);
  if (!target) return tell(name, "This app isn't available.");
  ask("Badge", "Leave it empty for no badge. The app can change it again.", [["Cancel", null, 1], ["Set", alert => {
    const text = String(alert.textFields()[0].text() || "").trim(), count = Math.floor(Number(text));
    target.setBadgeValue_(count > 0 ? Math.min(count, 99999) : null);
  }]], alert => {
    alert.addTextFieldWithConfigurationHandler_(null);
    alert.textFields()[0].setKeyboardType_(4);                // numbers
  });
}
const CONTAINER = /^(\/private)?\/var\/mobile\/Containers\/Data\/Application\/[0-9A-Fa-f-]{36}$/;
function clearCaches(id, name) {
  if (running(id)) return tell(name, "Close the app in the app switcher first.");
  const proxy = cls("LSApplicationProxy").applicationProxyForIdentifier_(id), url = proxy && proxy.dataContainerURL(), root = url ? String(url.path()) : "";
  if (!CONTAINER.test(root)) return tell(name, "This app has no data folder of its own.");
  const files = cls("NSFileManager").defaultManager(), list = path => files.call("contentsOfDirectoryAtPath:error:", path, null);
  const queue = [];
  let readable = false, removed = 0, failed = 0;
  for (const folder of [root + "/Library/Caches", root + "/tmp"]) {
    const items = list(folder);
    if (!items) continue;
    readable = true;
    for (const item of items) queue.push([folder + "/" + item, 0]);
  }
  if (!readable) return tell(name, "iOS doesn't let SpringBoard read this app's files.");
  if (!queue.length) return tell(name, "There is nothing to clear.");
  // One item at a time, large folders in parts, so SpringBoard is not held up
  const step = () => {
    if (!queue.length || !on) return tell(name, failed ? `Cleared ${removed} items. iOS kept ${failed}.` : "The caches are cleared.");
    const [path, depth] = queue.pop();
    const link = files.call("destinationOfSymbolicLinkAtPath:error:", path, null);      // a link goes, what it points to stays
    const inside = !link && depth < 2 ? list(path) : null;
    if (inside && inside.length && inside.length <= 200) { queue.push([path, 9]); for (const item of inside) queue.push([path + "/" + item, depth + 1]); }
    else if (files.call("removeItemAtPath:error:", path, null)) removed++;
    else failed++;
    after(0.005, () => safely(step));
  };
  step();
}
const copy = text => cls("UIPasteboard").generalPasteboard().setString_(text);
const pathOf = url => url ? String(url.path()) : "";
function moreInfo(id, name, proxy) {
  const lines = [], add = (label, value) => { if (value) lines.push(`${label}: ${value}`); };
  const read = fn => { try { return fn(); } catch (e) { return null; } };       // one missing value is no reason to show none
  const list = value => Array.isArray(value) ? value.map(String).join(", ") : "";
  const size = Number(read(() => proxy.staticDiskUsage())) || 0;
  add("Build", read(() => proxy.bundleVersion()));
  add("App size", size > 0 && read(() => cls("NSByteCountFormatter").call("stringFromByteCount:countStyle:", size, 0)));
  add("Needs iOS", read(() => proxy.minimumSystemVersion()));
  add("Built with SDK", read(() => proxy.sdkVersion()));
  add("Runs in the background for", list(read(() => proxy.UIBackgroundModes())));
  add("URL schemes", list(read(() => proxy.claimedURLSchemes().allObjects())));
  const bundle = pathOf(read(() => proxy.bundleURL())), data = pathOf(read(() => proxy.dataContainerURL()));
  add("\nApp folder", bundle);
  add("\nData folder", data);
  const groups = read(() => proxy.groupContainerURLs()), all = groups && typeof groups === "object" ? Object.keys(groups) : [];
  const shared = all.map(key => [key, pathOf(read(() => groups[key]))]).filter(g => g[1]);
  for (const [key, path] of shared) add("\n" + key, path);
  const buttons = [];
  if (bundle) buttons.push(["Copy App Folder", () => copy(bundle)]);
  if (data) buttons.push(["Copy Data Folder", () => copy(data)]);
  buttons.push(["Copy All", () => copy([name, id, ...lines].join("\n"))], ["Done", null, 1]);
  ask(name, lines.join("\n"), buttons);
}
function sheet(id) {
  const proxy = cls("LSApplicationProxy").applicationProxyForIdentifier_(id);
  if (!proxy) return;
  const name = String(proxy.localizedName() || id), version = proxy.shortVersionString(), item = Number(proxy.itemID()) || 0;
  ask(name, (version ? `Version ${version}\n` : "") + id, [
    ["Copy Bundle ID", () => copy(id)],
    ["More Info", () => moreInfo(id, name, proxy)],
    ["Edit Badge", () => editBadge(id, name)],
    ["Clear Caches", () => ask("Clear Caches?", `This deletes the caches and temporary files of ${name}. Documents and logins stay.`, [["Cancel", null, 1], ["Clear", () => clearCaches(id, name), 2]])],
    ["App Settings", () => open("app-prefs:" + id, "com.apple.Preferences")],
    ["iPhone Storage", () => open("prefs:root=General&path=STORAGE_MGMT", "com.apple.Preferences")],
    ...(item > 0 ? [["App Store Page", () => open("itms-apps://apps.apple.com/app/id" + item, "com.apple.AppStore")]] : []),
    ["Cancel", null, 1],
  ]);
}

// ---- resolution ----
// This shortcut prepares a size only. The separate Apps-tab package handles layout inside the target app.
const RES = id => "appresolution.size." + id;
function parseResolution(text) {
  const m = /^(\d{2,5})\s*[xX:\u00d7]\s*(\d{2,5})$/.exec(String(text || "").trim());
  if (!m) return null;
  const w = Number(m[1]), h = Number(m[2]);
  if (w < 100 || h < 100 || w > 8192 || h > 8192) return null;
  return { w, h, raw: w + "x" + h };
}
const defaults = () => cls("NSUserDefaults").standardUserDefaults();
function savedResolution(id) {
  try { const value = defaults().call("objectForKey:", RES(id)); return value ? parseResolution(String(value)) : null; } catch (e) { return null; }
}
function saveResolution(id, raw) {
  try {
    if (raw) defaults().call("setObject:forKey:", raw, RES(id));
    else defaults().call("removeObjectForKey:", RES(id));
    return true;
  } catch (e) { log("AppResolution: cannot save the size", String(e)); return false; }
}
const IN_APP_TARGETS = new Set(["ph.telegra.Telegraph"]);
function applySaved(id, res) {
  if (!saveResolution(id, res.raw)) return tell("AppResolution", "Couldn't save the size.");
  copy(res.raw);
  const next = IN_APP_TARGETS.has(id)
    ? "Paste it into Viewport in jinsb → Apps → Telegram, then tap Inject."
    : "Window sizing needs an app-specific package. This app doesn't have one yet.";
  tell("AppResolution", `${res.raw} saved and copied. ${next}`);
}
function resetResolution(id) {
  if (!saveResolution(id, null)) return tell("AppResolution", "Couldn't clear the saved size.");
  tell("AppResolution", IN_APP_TARGETS.has(id)
    ? "Saved size cleared. For full screen, also clear Viewport in jinsb → Apps → Telegram."
    : "Saved size cleared.");
}
function resolutionDialog(id) {
  const proxy = cls("LSApplicationProxy").applicationProxyForIdentifier_(id);
  const name = String((proxy && proxy.localizedName()) || id), current = savedResolution(id);
  const presets = String(pref("presets") || "").split(/[,\s]+/).map(s => s.trim()).filter(Boolean).slice(0, 4);
  const message = `Set a size for ${name}. Use 1080x1080 or 1080:1080. Apply saves and copies it.`
    + (presets.length ? `\nPresets: ${presets.join(", ")}` : "") + (current ? `\nCurrent: ${current.raw}` : "");
  ask("AppResolution", message, [
    ["Cancel", null, 1],
    ["Reset", () => resetResolution(id)],
    ["Apply", alert => {
      const res = parseResolution(String(alert.textFields()[0].text() || "").trim() || presets[0] || "");
      if (!res) return tell("AppResolution", "Use 1080x1080 or 1080:1080 (100–8192 per side).");
      applySaved(id, res);
    }],
  ], alert => {
    alert.addTextFieldWithConfigurationHandler_(null);
    const field = alert.textFields()[0];
    field.setKeyboardType_(1);                                 // letters and numbers: the x is needed
    field.setAutocapitalizationType_(0);
    field.setAutocorrectionType_(1);
    field.setPlaceholder_("1080x1080");
    if (current) field.setText_(current.raw);
  });
}

// ---- the icon's menu ----
hook("SBHomeScreenController", "iconManager:applicationShortcutItemsForIconView:", (self, orig, manager, view) => {
  const items = orig();
  if (!on || !pref("menu") || !items || !view.applicationBundleIdentifierForShortcuts()) return items;
  const item = cls("SBSApplicationShortcutItem").alloc().init();
  item.setType_(TYPE);
  item.setLocalizedTitle_("AppResolution");
  item.setIcon_(cls("SBSApplicationShortcutSystemIcon").alloc().initWithSystemImageName_("aspectratio"));
  return Array.isArray(items) ? [...items, item] : items.arrayByAddingObject_(item);
});
hook("SBHomeScreenController", "iconManager:shouldActivateApplicationShortcutItem:atIndex:forIconView:", (self, orig, manager, item, index, view) => {
  if (String(item.type()) !== TYPE) return orig();
  const id = view.applicationBundleIdentifierForShortcuts();
  if (id) after(0.45, () => safely(() => resolutionDialog(String(id))));       // the menu closes first
  return 0;
});

// ---- swipe up ----
// A recognizer needs an object to call. This one belongs to the iPad's dock, which an iPhone never uses, and the
// method does nothing there. The hook takes the call.
const TARGET = "SBFloatingDockController", ACTION = "_gestureRecognizerFailed:", NAME = "appresolution.swipe";
let swipe = null, target = null;
hook(TARGET, ACTION, (self, orig, recognizer) => {
  if (!recognizer || String(recognizer.name()) !== NAME) return orig();
  safely(() => {
    if (!on || shown) return;
    const view = recognizer.view();
    let hit = view.call("hitTest:withEvent:", recognizer.locationInView_(view), null);
    for (let i = 0; hit && i < 8; i++, hit = hit.superview()) {
      if (!has(hit, "applicationBundleIdentifierForShortcuts")) continue;
      const id = hit.applicationBundleIdentifierForShortcuts();
      if (id) after(0.01, () => safely(() => sheet(String(id))));
      return;
    }
  });
});
function update() { if (swipe) swipe.setEnabled_(on && !!pref("swipe")); }
onPrefs(update);
onSwitch(value => { on = !!value; update(); });
after(1, () => {
  target = cls(TARGET).alloc();
  swipe = cls("UISwipeGestureRecognizer").alloc().call("initWithTarget:action:", target, ACTION);
  swipe.setName_(NAME);
  swipe.setDirection_(4);                                     // up
  whenGone(swipe, "setEnabled:", 0);
  update();
  home().view().addGestureRecognizer_(swipe);
  log("AppResolution", VERSION, "ready");
});
