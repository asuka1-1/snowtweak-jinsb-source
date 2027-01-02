// SnowTweak 1.0.0
// Home Screen snowfall for Jinsb.
// Host gate and insertion checks are the proto.13 path: SBRootFolderView,
// flakes inserted below the icon lists and the dock, no fallback window.
// Rendering is one UIImageView + CAKeyframeAnimation per flake. No hooks,
// no CAEmitterLayer, no per-frame JavaScript, no custom subclass.
// This build has not been run on a device from the environment that wrote it.

const FLAKE_NAME = "com.snowtweak.jinsb.snow";
const FLAKE_SIZE = 16;
const MAX_WATCHER_ATTEMPTS = 20;

let flakeViews = [];
let flakeAnimationLayers = [];
let flakeReady = false;
let attachedHostView = null;
let attachedBoundsSignature = "";
let windowWatcher = null;
let running = true;
let loggedStart = false;
let loggedHost = false;
let watcherAttempts = 0;
let attaching = false;
let prefGeneration = 0;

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

function densityCount() {
  return Math.round(numPref("density", 12, 6, 18));
}

function speedValue() {
  return numPref("speed", 1, 0.4, 2);
}

function opacityValue() {
  return numPref("opacity", 0.85, 0.2, 1);
}

function settingsSignature() {
  return densityCount() + "|" + speedValue().toFixed(2) + "|" + opacityValue().toFixed(2);
}

function findHomeScreenHost() {
  const roots = views("SBRootFolderView");
  let selected = null;
  let selectedBounds = null;
  let selectedInsertIndex = -1;
  let selectedProtectedChildren = [];
  const rejected = [];

  for (let rootIndex = 0; rootIndex < roots.length; rootIndex++) {
    const root = roots[rootIndex];
    let rootHidden;
    let rootAlpha;
    let bounds;
    let window;
    let windowHidden;
    let windowKey;
    let iconLists;
    let dock;
    let subviews;
    let readError = null;

    try { rootHidden = root.isHidden(); }
    catch (error) { readError = "isHidden: " + String(error); }

    try { rootAlpha = Number(root.alpha()); }
    catch (error) { if (!readError) readError = "alpha: " + String(error); }

    try { bounds = root.bounds(); }
    catch (error) { if (!readError) readError = "bounds: " + String(error); }

    try { window = root.window(); }
    catch (error) { if (!readError) readError = "window: " + String(error); }

    if (window) {
      try { windowHidden = window.isHidden(); }
      catch (error) { if (!readError) readError = "window.isHidden: " + String(error); }
      try { windowKey = window.isKeyWindow(); }
      catch (error) { if (!readError) readError = "window.isKeyWindow: " + String(error); }
    }

    let reject = "eligible";
    if (readError) reject = "getter-error(" + readError + ")";
    else if (rootHidden) reject = "root-hidden";
    else if (!(rootAlpha >= 0.01)) reject = "root-alpha";
    else if (!window) reject = "root-window-nil";
    else if (windowHidden) reject = "window-hidden";
    else if (!windowKey) reject = "window-not-key";
    else if (!bounds || bounds.length < 4 || !(bounds[2] > 0) || !(bounds[3] > 0)) reject = "invalid-bounds";

    if (reject !== "eligible") {
      rejected.push("#" + rootIndex + "=" + reject);
      continue;
    }

    try { iconLists = root.iconListViews(); }
    catch (error) { rejected.push("#" + rootIndex + "=iconListViews:" + String(error)); continue; }
    try { dock = root.dockView(); }
    catch (error) { rejected.push("#" + rootIndex + "=dockView:" + String(error)); continue; }
    try { subviews = root.subviews(); }
    catch (error) { rejected.push("#" + rootIndex + "=subviews:" + String(error)); continue; }

    if (!iconLists || iconLists.length === 0 || !subviews) {
      rejected.push("#" + rootIndex + "=missing-icon-lists-or-subviews");
      continue;
    }

    function directChildUnderRoot(target) {
      let current = target;
      for (let depth = 0; current && depth < 12; depth++) {
        let parent = null;
        try { parent = current.superview(); }
        catch (error) { return { child: null, error: String(error) }; }
        if (!parent) return { child: null, error: "superview-nil" };
        try {
          if (parent.isEqual_(root)) return { child: current, error: null };
        } catch (error) {
          return { child: null, error: "root comparison: " + String(error) };
        }
        current = parent;
      }
      return { child: null, error: "ancestor-depth-limit" };
    }

    function indexOfChild(child) {
      if (!child) return -1;
      for (let j = 0; j < subviews.length; j++) {
        try { if (subviews[j].isEqual_(child)) return j; } catch (_) {}
      }
      return -1;
    }

    let insertIndex = subviews.length;
    const protectedChildren = [];
    let iconTargetsResolved = 0;
    let dockResolved = !dock;

    for (let i = 0; i < iconLists.length; i++) {
      const resolved = directChildUnderRoot(iconLists[i]);
      const childIndex = indexOfChild(resolved.child);
      if (childIndex >= 0) {
        iconTargetsResolved++;
        protectedChildren.push(resolved.child);
        if (childIndex < insertIndex) insertIndex = childIndex;
      }
    }

    if (dock) {
      const resolvedDock = directChildUnderRoot(dock);
      const dockIndex = indexOfChild(resolvedDock.child);
      if (dockIndex >= 0) {
        dockResolved = true;
        protectedChildren.push(resolvedDock.child);
        if (dockIndex < insertIndex) insertIndex = dockIndex;
      }
    }

    if (iconTargetsResolved !== iconLists.length || !dockResolved
        || insertIndex < 0 || insertIndex >= subviews.length
        || protectedChildren.length !== iconLists.length + (dock ? 1 : 0)) {
      rejected.push("#" + rootIndex + "=protected-host-unresolved");
      continue;
    }

    let orderingValid = true;
    for (let i = 0; i < protectedChildren.length; i++) {
      const found = indexOfChild(protectedChildren[i]);
      if (found < 0 || found < insertIndex) orderingValid = false;
    }
    if (!orderingValid) {
      rejected.push("#" + rootIndex + "=protected-child-order-invalid");
      continue;
    }

    selected = root;
    selectedBounds = bounds;
    selectedInsertIndex = insertIndex;
    selectedProtectedChildren = protectedChildren;
    break;
  }

  if (!loggedHost) {
    if (!selected) {
      if (roots.length > 0) note("no eligible Home Screen root; not attaching. " + rejected.join(", "));
    } else {
      note("Home Screen root selected; insertIndex=" + selectedInsertIndex);
    }
    loggedHost = true;
  }
  if (!selected) return null;
  return {
    view: selected,
    bounds: selectedBounds,
    insertIndex: selectedInsertIndex,
    protectedChildren: selectedProtectedChildren
  };
}

function removeFlakes() {
  const viewsToRemove = flakeViews.slice();
  const layersToRemove = flakeAnimationLayers.slice();
  for (let i = 0; i < viewsToRemove.length; i++) {
    const view = viewsToRemove[i];
    try {
      const layer = layersToRemove[i] || view.layer();
      if (layer) layer.removeAllAnimations();
    } catch (error) {
      note("remove animation #" + i + ": " + String(error));
    }
    try { view.removeFromSuperview(); }
    catch (error) { note("detach flake #" + i + ": " + String(error)); }
  }
  flakeViews = [];
  flakeAnimationLayers = [];
  flakeReady = false;
}

function flakeLayout(i, count, speed) {
  const span = Math.max(count, 1);
  const x = 0.08 + ((i * 0.618033988749895) % 1) * 0.84;
  const y = (i + 0.35) / span;
  const drift = ((i % 2) === 0 ? 1 : -1) * (4 + (i % 5));
  const duration = (8.6 + (i % 6) * 0.55) / speed;
  return { x: x, y: y > 0.92 ? 0.92 : y, drift: drift, duration: duration };
}

function makeFlakes(hostView, hostBounds, insertIndex, protectedChildren) {
  const count = densityCount();
  const speed = speedValue();
  const opacity = opacityValue();
  try {
    const image = cls("UIImage").systemImageNamed_("snowflake");
    if (!image) {
      note("SF Symbol snowflake unavailable; nothing attached");
      return false;
    }
    const whiteColor = cls("UIColor").whiteColor();
    const tinted = image.imageWithTintColor_(whiteColor);
    if (!tinted) {
      note("could not tint the snowflake; nothing attached");
      return false;
    }
    const point = cls("NSValue").valueWithCGPoint_;
    if (!point) {
      note("CGPoint bridge unavailable; nothing attached");
      return false;
    }

    const left = Number(hostBounds[0]) || 0;
    const top = Number(hostBounds[1]) || 0;
    const width = Number(hostBounds[2]);
    const height = Number(hostBounds[3]);
    if (!(width > 0) || !(height > 0)) return false;
    const yEnd = top + height + FLAKE_SIZE;

    for (let i = 0; i < count; i++) {
      const layout = flakeLayout(i, count, speed);
      const x = left + width * layout.x;
      const y = top + height * layout.y;
      const midY = y + (yEnd - y) * 0.55;
      let view = null;
      try {
        view = cls("UIImageView").alloc().initWithImage_(tinted);
        if (!view) throw new Error("UIImageView creation failed");
        view.setBounds_([0, 0, FLAKE_SIZE, FLAKE_SIZE]);
        view.setCenter_([x, y]);
        view.setContentMode_(1);
        view.setTintColor_(whiteColor);
        view.setUserInteractionEnabled_(false);
        view.setOpaque_(false);
        view.setBackgroundColor_(cls("UIColor").clearColor());
        view.setAlpha_(opacity);
        hostView.insertSubview_atIndex_(view, insertIndex);
        flakeViews.push(view);

        const currentSiblings = hostView.subviews();
        let flakeIndex = -1;
        for (let j = 0; j < currentSiblings.length; j++) {
          try { if (currentSiblings[j].isEqual_(view)) { flakeIndex = j; break; } } catch (_) {}
        }
        if (flakeIndex < 0) throw new Error("inserted flake is not a direct host child");
        for (let j = 0; j < protectedChildren.length; j++) {
          let protectedIndex = -1;
          for (let k = 0; k < currentSiblings.length; k++) {
            try { if (currentSiblings[k].isEqual_(protectedChildren[j])) { protectedIndex = k; break; } } catch (_) {}
          }
          if (protectedIndex <= flakeIndex) {
            throw new Error("icon or dock would sit behind a flake");
          }
        }

        const layer = view.layer();
        if (!layer) throw new Error("backing layer unavailable");
        layer.setName_(FLAKE_NAME + "-" + i);
        layer.setMasksToBounds_(false);

        const animation = cls("CAKeyframeAnimation").animationWithKeyPath_("position");
        if (!animation) throw new Error("CAKeyframeAnimation unavailable");
        animation.setValues_([
          point([x, y]),
          point([x + layout.drift, midY]),
          point([x + layout.drift * 0.5, yEnd])
        ]);
        animation.setKeyTimes_([0, 0.55, 1]);
        animation.setCalculationMode_("linear");
        animation.setDuration_(layout.duration);
        animation.setRepeatCount_(1000000);
        animation.setRemovedOnCompletion_(false);
        animation.setFillMode_("forwards");
        layer.addAnimation_forKey_(animation, "snow-fall-loop");
        flakeAnimationLayers.push(layer);
      } catch (error) {
        if (view) {
          try { view.removeFromSuperview(); } catch (_) {}
        }
        throw new Error("flake #" + i + ": " + String(error));
      }
    }

    flakeReady = flakeViews.length === count;
    if (!flakeReady) {
      removeFlakes();
      return false;
    }
    for (let i = 0; i < flakeViews.length; i++) {
      whenGone(flakeViews[i], "setHidden:", 1);
    }
    note("snowfall attached; flakes=" + flakeViews.length
      + " speed=" + speed + " opacity=" + opacity);
    return true;
  } catch (error) {
    note("snowfall failed; removed partial flakes: " + String(error));
    removeFlakes();
    return false;
  }
}

function attachOrRefresh(reason) {
  if (!running || attaching) return;
  attaching = true;
  try {
    const host = findHomeScreenHost();
    if (!host) {
      if (!loggedStart) note("Home Screen root not ready yet (" + reason + ")");
      loggedStart = true;
      return;
    }
    const rootView = host.view;
    const bounds = host.bounds;
    if (!bounds || bounds.length < 4) return;
    const signature = String(bounds) + "|index=" + host.insertIndex + "|" + settingsSignature();
    const sameHost = attachedHostView && !!rootView.isEqual_(attachedHostView);
    if (sameHost && signature === attachedBoundsSignature && flakeViews.length === densityCount() && flakeReady) return;

    removeFlakes();
    if (flakeViews.length > 0) {
      note("old flakes still attached; waiting before replacing them");
      return;
    }
    attachedHostView = rootView;
    attachedBoundsSignature = signature;
    makeFlakes(rootView, bounds, host.insertIndex, host.protectedChildren);
    loggedStart = true;
  } catch (error) {
    note("attach failed: " + String(error));
  } finally {
    attaching = false;
  }
}

function stopWatcher() {
  if (!windowWatcher) return;
  const cancel = windowWatcher;
  windowWatcher = null;
  try { cancel(); } catch (_) {}
}

function startPrototype() {
  running = true;
  attachOrRefresh("start");
  if (windowWatcher) return;
  watcherAttempts = 0;
  windowWatcher = every(2, () => {
    watcherAttempts++;
    attachOrRefresh("watcher");
    if (flakeReady) {
      stopWatcher();
      note("host watcher stopped; snow is attached");
    } else if (watcherAttempts >= MAX_WATCHER_ATTEMPTS) {
      stopWatcher();
      note("host watcher stopped after " + watcherAttempts + " tries; nothing was attached");
    }
  });
}

function stopPrototype() {
  running = false;
  prefGeneration++;
  stopWatcher();
  flakeReady = false;
  removeFlakes();
  attachedHostView = null;
  attachedBoundsSignature = "";
  loggedHost = false;
  loggedStart = false;
  note("stopped; snow removed");
}

note("SnowTweak 1.0.0 evaluated");
startPrototype();
onSwitch(on => {
  if (on) startPrototype();
  else stopPrototype();
});
onPrefs(() => {
  if (!running) return;
  const generation = ++prefGeneration;
  after(0.45, () => {
    if (generation !== prefGeneration || !running) return;
    loggedHost = false;
    attachOrRefresh("prefs");
  });
});
