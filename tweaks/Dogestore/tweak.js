// Dogestore — install-less app icons. Runs in SpringBoard.
// Everything is SpringBoard-side objects; nothing is registered with lsd.

var STORE = "/var/mobile/Library/Dogestore";
var APPS  = STORE + "/apps.json";

// ---- store (no fs API in the pump: NSData/NSString do it) ----------------

function readIndex() {
  var d = cls("NSData").dataWithContentsOfFile(APPS);
  if (!d) return [];
  var s = cls("NSString").alloc().initWithData_encoding(d, 4);
  try { return JSON.parse(s.toString()); } catch (e) { return []; }
}

function writeIndex(list) {
  var s = cls("NSString").stringWithString(JSON.stringify(list));
  var err = [0];
  s.writeToFile_atomically_encoding_error(APPS, true, 4, err);
  log("index: " + list.length + " app(s)");
}

// ---- the fake app record ------------------------------------------------

function addFakeApp(rec) {
  var list = readIndex();
  list.push(rec);
  writeIndex(list);
  buildApp(rec);
}

// ---- SpringBoard objects ------------------------------------------------

function buildApp(rec) {
  var ctl = cls("SBApplicationController").sharedInstance();
  if (!ctl) { log("no SBApplicationController"); return; }

  var info = cls("SBApplicationInfo").alloc().init();
  info.setValue_forKey(rec.bundleId, "bundleIdentifier");
  info.setValue_forKey(rec.name, "displayName");
  info.setValue_forKey(rec.executable, "executablePath");
  info.setValue_forKey(rec.container, "dataContainerURL");

  var app = cls("SBApplication").alloc().initWithApplicationInfo(info);
  app.setValue_forKey(1, "_fakeAppsFake");

  var apps = ctl.valueForKey("_applications");
  if (apps) apps.setObject_forKey(app, rec.bundleId);

  var icon = cls("SBApplicationIcon").alloc().initWithApplication(app);
  if (!icon) { log("no icon for " + rec.bundleId); return; }
  icon.setValue_forKey(1, "_fakeAppsFake");

  if (rec.iconPng) {
    var img = cls("UIImage").imageWithContentsOfFile(rec.iconPng);
    if (img) icon.setValue_forKey(img, "_fakeAppsImage");
  }

  var mgr = cls("SBHIconManager").sharedInstance();
  if (!mgr) return;
  var model = mgr.iconModel();
  var leafs = model.leafIcons();
  if (!leafs.containsObject(icon)) {
    var n = model.icons().count();
    model.addIcon(icon);
    if (n > 1) model.addIcon_atIndex(icon, n - 1);
  }
  mgr.layoutIconsIfNeeded();
  log("built " + rec.bundleId);
}

function removeApp(bundleId) {
  var ctl = cls("SBApplicationController").sharedInstance();
  var apps = ctl && ctl.valueForKey("_applications");
  if (apps) apps.removeObjectForKey(bundleId);

  var mgr = cls("SBHIconManager").sharedInstance();
  var model = mgr && mgr.iconModel();
  if (model) {
    var all = model.leafIcons().allObjects();
    for (var i = 0; i < all.count(); i++) {
      var ic = all.objectAtIndex(i);
      if (ic.valueForKey("_fakeAppsFake")) model.removeIcon(ic);
    }
    mgr.layoutIconsIfNeeded();
  }
  var sw = cls("SBAppSwitcherController").sharedInstance();
  if (sw) sw.removeLayout_bundleId(bundleId);
}

// ---- open ---------------------------------------------------------------

function findRec(bundleId) {
  var list = readIndex();
  for (var i = 0; i < list.length; i++) if (list[i].bundleId === bundleId) return list[i];
  return null;
}

function openApp(rec) {
  if (globalThis.fakeAppsSpawn) {
    var pid = fakeAppsSpawn(rec.executable, rec.container);
    if (pid) { rec.pid = pid; savePid(rec.bundleId, pid); }
  } else {
    log("spawn stub: " + rec.executable);
  }
  seedSnapshot(rec);
  addSwitcherCard(rec.bundleId);
}

function savePid(bundleId, pid) {
  var list = readIndex();
  for (var i = 0; i < list.length; i++) if (list[i].bundleId === bundleId) list[i].pid = pid;
  writeIndex(list);
}

// ---- switcher -----------------------------------------------------------

function addSwitcherCard(bundleId) {
  var sw = cls("SBAppSwitcherController").sharedInstance();
  if (!sw) return;
  if (!cls("SBAppLayout") || !cls("SBDisplayItem")) return;

  var item = cls("SBDisplayItem").displayItemWithType_bundleIdentifier_portrait(
    3 /* SBDisplayItemTypeApplication */, bundleId, true);
  var layout = cls("SBAppLayout").appLayoutWithItems(item);
  if (!layout) return;
  layout.setValue_forKey(bundleId, "_fakeAppsBundleId");
  sw.addLayout(layout);
}

function seedSnapshot(rec) {
  if (!pref("snap")) return;
  if (!rec.snapshot) return;
  var dir = "/var/mobile/Library/SplashBoard/Snapshots/";
  var d = cls("NSFileManager").defaultManager();
  try { d.createDirectoryAtPath_withIntermediateDirectories_attributes_error(dir + rec.bundleId, true, null, [0]); } catch (e) { }
  var img = cls("UIImage").imageWithContentsOfFile(rec.snapshot);
  if (!img) return;
  var data = cls("UIImagePNGRepresentation")(img);
  var p = dir + rec.bundleId + "/" + (device.width * device.scale) + "x" + (device.height * device.scale) + "@" + device.scale + "x.png";
  data.writeToFile_atomically(p, true);
}

// ---- the picker ---------------------------------------------------------

function showPicker() {
  var DT = cls("UTType");
  var types = DT && DT.typeWithIdentifier("public.archive") ? [DT.typeWithIdentifier("public.archive")] : [];
  var p = cls("UIDocumentPickerViewController").alloc()["initForOpeningContentTypes_"](types);
  if (!p) { log("no picker"); return; }
  p.setValue_forKey(globalThis, "_fakeAppsCtx");

  var del = cls("FakeAppsPicker").alloc().init();
  p.setDelegate(del);

  var sb = cls("SpringBoard").sharedInstance();
  var top = sb && sb.topViewController ? sb.topViewController() : cls("SBHomeScreenController").sharedInstance();
  top.presentViewController_animated_completion(p, true, null);
  log("picker up");
}

function pickedIpa(url) {
  var path = url.path();
  log("picked " + path);
  var name = path.lastPathComponent().stringByDeletingPathExtension();
  var id = "fake." + name.toLowerCase().replace(/[^a-z0-9.\-_]/g, "");
  var dir = STORE + "/apps/" + id;

  var d = cls("NSFileManager").defaultManager();
  try { d.createDirectoryAtPath_withIntermediateDirectories_attributes_error(dir, true, null, [0]); } catch (e) { }

  if (globalThis.fakeAppsUnzip) fakeAppsUnzip(path, dir);
  else log("unzip stub: " + path + " -> " + dir);

  var exe = dir + "/bundle/" + name + ".app/" + name;
  var rec = {
    bundleId: id, name: name, executable: exe,
    container: dir + "/data", iconPng: dir + "/icon.png",
    snapshot: dir + "/snapshot.png", pid: 0
  };
  addFakeApp(rec);
  log("added " + name);
}

// ---- hooks --------------------------------------------------------------

function hooks() {
  // a tap on a fake icon opens it instead of asking lsd for the bundle id
  var t = hook("SBApplicationIcon", "open", function (self, orig) {
    var app = self.application();
    if (app && app.valueForKey("_fakeAppsFake")) {
      var rec = findRec(app.bundleIdentifier());
      if (rec) { openApp(rec); return; }
    }
    return orig();
  });

  // switcher card tap / swipe
  var r = hook("SBAppSwitcherController", "_reopenLayout:", function (self, orig, layout) {
    var b = layout && layout.valueForKey("_fakeAppsBundleId");
    var rec = b && findRec(b);
    if (rec) {
      if (rec.pid && globalThis.fakeAppsForeground) { fakeAppsForeground(rec.pid); return; }
      openApp(rec);
      return;
    }
    return orig(layout);
  });

  var x = hook("SBAppSwitcherController", "removeLayout:", function (self, orig, layout) {
    var b = layout && layout.valueForKey("_fakeAppsBundleId");
    if (b) { savePid(b, 0); return orig(layout); }
    return orig(layout);
  });

  return [t, r, x];
}

// ---- boot ---------------------------------------------------------------

var saved = hooks();

function boot() {
  var list = readIndex();
  log("boot: " + list.length);
  for (var i = 0; i < list.length; i++) buildApp(list[i]);
}

onPrefs(function (k) {
  if (k === "add")     { showPicker(); setPref("add", false); }
  if (k === "rebuild") { boot();       setPref("rebuild", false); }
  if (k === "clear") {
    var list = readIndex();
    for (var i = 0; i < list.length; i++) removeApp(list[i].bundleId);
    writeIndex([]);
    setPref("clear", false);
  }
});

onSwitch(function (on) {
  if (on) { saved = hooks(); boot(); }
  else { saved.forEach(function (turn) { if (turn) turn(false); }); }
});

after(1.5, boot);