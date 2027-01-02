// SnowTweak 2.0.0
// A new Home Screen snowfall. Not a continuation of the diagnostic prototypes.
// Snow is inserted only behind the icon lists and the dock. No hooks, no
// emitter, no per-frame loop. This build has not been run on a device.

const FLAKE_NAME = "com.snowtweak.jinsb.snow";

let flakes = [];
let hostView = null;
let hostSignature = "";
let watcher = null;
let running = true;
let attaching = false;
let prefGeneration = 0;
let announced = false;

function note(message) {
  try { log("[SnowTweak] " + message); } catch (_) {}
}

function numPref(key, fallback, lo, hi) {
  let value = NaN;
  try { value = Number(pref(key)); } catch (_) {}
  if (!Number.isFinite(value)) value = fallback;
  if (value < lo) return lo;
  if (value > hi) return hi;
  return value;
}

function densityCount() { return Math.round(numPref("density", 14, 8, 20)); }
function speedValue() { return numPref("speed", 1, 0.5, 2); }
function opacityValue() { return numPref("opacity", 0.8, 0.35, 1); }

function settingsKey() {
  return densityCount() + "|" + speedValue().toFixed(2) + "|" + opacityValue().toFixed(2);
}

function childIndex(subviews, child) {
  if (!child) return -1;
  for (let i = 0; i < subviews.length; i++) {
    try { if (subviews[i].isEqual_(child)) return i; } catch (_) {}
  }
  return -1;
}

function directChild(root, target) {
  let current = target;
  for (let depth = 0; current && depth < 12; depth++) {
    let parent = null;
    try { parent = current.superview(); }
    catch (error) { return { child: null, error: String(error) }; }
    if (!parent) return { child: null, error: "no-superview" };
    try {
      if (parent.isEqual_(root)) return { child: current, error: null };
    } catch (error) {
      return { child: null, error: String(error) };
    }
    current = parent;
  }
  return { child: null, error: "too-deep" };
}

function findHost() {
  const roots = views("SBRootFolderView");
  for (let n = 0; n < roots.length; n++) {
    const root = roots[n];
    let hidden, alpha, bounds, window, windowHidden, windowKey, lists, dock, subviews;
    try {
      hidden = root.isHidden();
      alpha = Number(root.alpha());
      bounds = root.bounds();
      window = root.window();
      if (!window) continue;
      windowHidden = window.isHidden();
      windowKey = window.isKeyWindow();
      if (hidden || !(alpha >= 0.01) || windowHidden || !windowKey) continue;
      if (!bounds || bounds.length < 4 || !(bounds[2] > 0) || !(bounds[3] > 0)) continue;
      lists = root.iconListViews();
      dock = root.dockView();
      subviews = root.subviews();
    } catch (_) {
      continue;
    }
    if (!lists || !lists.length || !subviews || !subviews.length) continue;

    const protectedChildren = [];
    let insertAt = subviews.length;
    let listsFound = 0;
    for (let i = 0; i < lists.length; i++) {
      const resolved = directChild(root, lists[i]);
      const index = childIndex(subviews, resolved.child);
      if (index < 0) continue;
      listsFound++;
      protectedChildren.push(resolved.child);
      if (index < insertAt) insertAt = index;
    }
    let dockFound = !dock;
    if (dock) {
      const resolved = directChild(root, dock);
      const index = childIndex(subviews, resolved.child);
      if (index >= 0) {
        dockFound = true;
        protectedChildren.push(resolved.child);
        if (index < insertAt) insertAt = index;
      }
    }
    if (listsFound !== lists.length || !dockFound) continue;
    if (insertAt < 0 || insertAt >= subviews.length) continue;
    let orderOk = true;
    for (let i = 0; i < protectedChildren.length; i++) {
      const index = childIndex(subviews, protectedChildren[i]);
      if (index < insertAt) orderOk = false;
    }
    if (!orderOk) continue;
    return { view: root, bounds: bounds, insertAt: insertAt, protectedChildren: protectedChildren };
  }
  return null;
}

function clearSnow() {
  const gone = flakes.splice(0, flakes.length);
  for (let i = 0; i < gone.length; i++) {
    try {
      const layer = gone[i].layer();
      if (layer) layer.removeAllAnimations();
    } catch (_) {}
    try { gone[i].removeFromSuperview(); } catch (_) {}
  }
}

function flakePlan(i, count, bounds, speed, opacity) {
  const left = Number(bounds[0]) || 0;
  const top = Number(bounds[1]) || 0;
  const width = Number(bounds[2]);
  const height = Number(bounds[3]);
  const size = 9 + (i % 5) * 2;
  const x = left + width * (0.05 + ((i * 0.618033988749895) % 1) * 0.9);
  const sway = (12 + (i % 4) * 7) * (i % 2 ? 1 : -1);
  const y0 = top - size - 6 - (i % 3) * 14;
  const y1 = top + height * 0.34;
  const y2 = top + height * 0.7;
  const y3 = top + height + size + 10;
  return {
    size: size,
    duration: (8.2 + (i % 6) * 0.7) / speed,
    phase: (i * 0.37) % 1,
    alpha: opacity * (0.62 + (i % 5) * 0.08),
    points: [
      [x, y0],
      [x + sway, y1],
      [x - sway * 0.65, y2],
      [x + sway * 0.2, y3]
    ]
  };
}

function makeSnow(host) {
  const count = densityCount();
  const speed = speedValue();
  const opacity = opacityValue();
  const image = cls("UIImage").systemImageNamed_("snowflake");
  if (!image) {
    note("snowflake symbol is unavailable");
    return false;
  }
  const white = cls("UIColor").whiteColor();
  const tinted = image.imageWithTintColor_(white);
  const point = cls("NSValue").valueWithCGPoint_;
  if (!tinted || !point) {
    note("could not prepare the snowflake image");
    return false;
  }

  try {
    for (let i = 0; i < count; i++) {
      const plan = flakePlan(i, count, host.bounds, speed, opacity);
      const view = cls("UIImageView").alloc().initWithImage_(tinted);
      if (!view) throw new Error("view #" + i + " was not created");
      view.setBounds_([0, 0, plan.size, plan.size]);
      view.setCenter_(plan.points[0]);
      view.setContentMode_(1);
      view.setTintColor_(white);
      view.setUserInteractionEnabled_(false);
      view.setOpaque_(false);
      view.setBackgroundColor_(cls("UIColor").clearColor());
      view.setAlpha_(plan.alpha > 1 ? 1 : plan.alpha);
      host.view.insertSubview_atIndex_(view, host.insertAt);
      flakes.push(view);

      const siblings = host.view.subviews();
      const mine = childIndex(siblings, view);
      if (mine < 0) throw new Error("flake #" + i + " is not on the host");
      for (let p = 0; p < host.protectedChildren.length; p++) {
        const at = childIndex(siblings, host.protectedChildren[p]);
        if (at <= mine) throw new Error("icons would render behind the snow");
      }

      const layer = view.layer();
      if (!layer) throw new Error("flake #" + i + " has no layer");
      layer.setName_(FLAKE_NAME + "-" + i);
      layer.setMasksToBounds_(false);

      const fall = cls("CAKeyframeAnimation").animationWithKeyPath_("position");
      if (!fall) throw new Error("keyframe animation is unavailable");
      const values = [];
      for (let p = 0; p < plan.points.length; p++) values.push(point(plan.points[p]));
      fall.setValues_(values);
      fall.setKeyTimes_([0, 0.34, 0.7, 1]);
      fall.setCalculationMode_("linear");
      fall.setDuration_(plan.duration);
      fall.setRepeatCount_(1000000);
      fall.setRemovedOnCompletion_(false);
      fall.setFillMode_("forwards");
      try { fall.setTimeOffset_(plan.duration * plan.phase); } catch (_) {}
      layer.addAnimation_forKey_(fall, "snow-fall");
      whenGone(view, "setHidden:", 1);
    }
  } catch (error) {
    clearSnow();
    note("did not attach snow: " + String(error));
    return false;
  }

  note("snow on; flakes=" + flakes.length + " speed=" + speed + " opacity=" + opacity);
  return flakes.length === count;
}

function sync(reason) {
  if (!running || attaching) return;
  attaching = true;
  try {
    const host = findHost();
    if (!host) {
      if (!announced) note("Home Screen is not ready (" + reason + ")");
      announced = true;
      return;
    }
    const signature = String(host.bounds) + "|" + host.insertAt + "|" + settingsKey();
    const same = hostView && host.view.isEqual_(hostView);
    if (same && signature === hostSignature && flakes.length === densityCount()) return;
    clearSnow();
    hostView = host.view;
    hostSignature = signature;
    makeSnow(host);
    announced = true;
  } catch (error) {
    note("sync failed: " + String(error));
  } finally {
    attaching = false;
  }
}

function stopWatcher() {
  if (!watcher) return;
  const cancel = watcher;
  watcher = null;
  try { cancel(); } catch (_) {}
}

function startSnow() {
  running = true;
  sync("start");
  if (watcher) return;
  let tries = 0;
  watcher = every(2, () => {
    tries++;
    sync("watch");
    if (flakes.length === densityCount() || tries >= 20) stopWatcher();
  });
}

function stopSnow() {
  running = false;
  prefGeneration++;
  stopWatcher();
  clearSnow();
  hostView = null;
  hostSignature = "";
  announced = false;
  note("snow off");
}

note("SnowTweak 2.0.0");
startSnow();
onSwitch(on => { if (on) startSnow(); else stopSnow(); });
onPrefs(() => {
  if (!running) return;
  const generation = ++prefGeneration;
  after(0.4, () => {
    if (generation !== prefGeneration || !running) return;
    sync("prefs");
  });
});
