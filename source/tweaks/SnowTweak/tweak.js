// SnowTweak — multi-flake keyframe snowfall prototype for Jinsb (proto.10 continuous white flakes).
// This branch creates a small fixed set of UIImageViews, each with one looping CAKeyframeAnimation.
// No CAEmitterLayer, JS per-frame loop, custom Objective-C subclass, or dylib.

const FLAKE_NAME = "com.snowtweak.jinsb.keyframe-prototype";
const FLAKE_SIZE = 16;
const FLAKE_COUNT = 6;
const FLAKE_X = [0.10, 0.27, 0.44, 0.61, 0.78, 0.92];
const FLAKE_Y = [0.06, 0.22, 0.38, 0.54, 0.70, 0.86];
const FLAKE_DRIFT = [6, -5, 7, -6, 4, -7];
const FLAKE_DURATION = [8.4, 10.1, 9.2, 11.3, 8.9, 10.7];
let flakeViews = [];
let flakeAnimationLayers = [];
let flakeReady = false;
let attachedHostView = null;
let attachedBoundsSignature = "";
let windowWatcher = null;
let running = true;
let loggedStart = false;
let loggedWindowInventory = false;
let loggedNoEligibleWindow = false;
let watcherAttempts = 0;
const MAX_WATCHER_ATTEMPTS = 20;

function note(message) {
  try { log("[SnowTweak][KeyframeProto] " + message); } catch (_) {}
}

function findHomeScreenHost() {
  const roots = views("SBRootFolderView");
  let selected = null;
  let selectedBounds = null;
  let selectedInsertIndex = -1;
  let selectedProtectedChildren = null;
  const inventory = [];

  // Diagnostic-only revision: inspect every eligibility gate independently.
  // The acceptance conditions and insertion strategy remain unchanged.
  for (let rootIndex = 0; rootIndex < roots.length; rootIndex++) {
    const root = roots[rootIndex];
    const state = [];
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

    try { rootHidden = root.isHidden(); state.push("rootHidden=" + rootHidden); }
    catch (error) { readError = "isHidden: " + String(error); state.push("rootHidden=ERROR"); }

    try { rootAlpha = Number(root.alpha()); state.push("rootAlpha=" + rootAlpha); }
    catch (error) { if (!readError) readError = "alpha: " + String(error); state.push("rootAlpha=ERROR"); }

    try { bounds = root.bounds(); state.push("bounds=" + String(bounds)); }
    catch (error) { if (!readError) readError = "bounds: " + String(error); state.push("bounds=ERROR"); }

    try { window = root.window(); state.push("window=" + (window ? String(window) : "nil")); }
    catch (error) { if (!readError) readError = "window: " + String(error); state.push("window=ERROR"); }

    if (window) {
      try { windowHidden = window.isHidden(); state.push("windowHidden=" + windowHidden); }
      catch (error) { if (!readError) readError = "window.isHidden: " + String(error); state.push("windowHidden=ERROR"); }
      try { windowKey = window.isKeyWindow(); state.push("windowKey=" + windowKey); }
      catch (error) { if (!readError) readError = "window.isKeyWindow: " + String(error); state.push("windowKey=ERROR"); }
    } else {
      state.push("windowHidden=n/a,windowKey=n/a");
    }

    if (!readError && !rootHidden && rootAlpha >= 0.01 && window && !windowHidden && windowKey
        && bounds && bounds.length >= 4 && bounds[2] > 0 && bounds[3] > 0) {
      try { iconLists = root.iconListViews(); state.push("iconLists=" + (iconLists ? iconLists.length : "nil")); }
      catch (error) { readError = "iconListViews: " + String(error); state.push("iconLists=ERROR"); }
      try { dock = root.dockView(); state.push("dock=" + !!dock); }
      catch (error) { if (!readError) readError = "dockView: " + String(error); state.push("dock=ERROR"); }
      try { subviews = root.subviews(); state.push("subviews=" + (subviews ? subviews.length : "nil")); }
      catch (error) { if (!readError) readError = "subviews: " + String(error); state.push("subviews=ERROR"); }
      if (readError) {
        inventory.push("candidate#" + rootIndex + " getter-error-after-eligibility=" + readError + " {" + state.join(",") + "}");
        continue;
      }
    } else {
      state.push("iconLists/dock/subviews=not-read-before-eligibility");
    }

    let reject = "eligible";
    if (readError) reject = "getter-error(" + readError + ")";
    else if (rootHidden) reject = "root-hidden";
    else if (!(rootAlpha >= 0.01)) reject = "root-alpha-below-0.01-or-invalid";
    else if (!window) reject = "root-window-nil";
    else if (windowHidden) reject = "window-hidden";
    else if (!windowKey) reject = "window-not-key";
    else if (!bounds || bounds.length < 4 || !(bounds[2] > 0) || !(bounds[3] > 0)) reject = "invalid-bounds";

    inventory.push("candidate#" + rootIndex + " " + String(root) + " {" + state.join(",") + "} gate=" + reject);
    if (reject !== "eligible") continue;

    if (!iconLists || iconLists.length === 0 || !subviews) {
      inventory.push("candidate#" + rootIndex + " rejected=missing-iconListViews-or-subviews");
      continue;
    }

    // iconListViews and dockView are logical host properties, not
    // guaranteed to be direct SBRootFolderView subviews. Resolve each target
    // upward to its direct child under root, then match that child in subviews.
    // This keeps insertion ordering correct when SpringBoard adds wrappers.
    function directChildUnderRoot(target) {
      let current = target;
      const chain = [];
      for (let depth = 0; current && depth < 12; depth++) {
        let parent = null;
        try { parent = current.superview(); }
        catch (error) {
          chain.push("superview-error=" + String(error));
          return { child: null, chain: chain.join(" <- "), error: String(error) };
        }
        if (!parent) {
          chain.push(String(current) + " <- nil");
          return { child: null, chain: chain.join(" <- "), error: null };
        }
        chain.push(String(current) + " <- " + String(parent));
        try {
          if (parent.isEqual_(root)) return { child: current, chain: chain.join(" <- "), error: null };
        } catch (error) {
          return { child: null, chain: chain.join(" <- "), error: "root comparison: " + String(error) };
        }
        current = parent;
      }
      return { child: null, chain: chain.join(" <- "), error: "ancestor-depth-limit" };
    }

    let insertIndex = subviews.length;
    const targetDiagnostics = [];
    const directChildren = [];
    let iconTargetsResolved = 0;
    let dockResolved = !dock;

    for (let i = 0; i < iconLists.length; i++) {
      const resolved = directChildUnderRoot(iconLists[i]);
      let childIndex = -1;
      if (resolved.child) {
        for (let j = 0; j < subviews.length; j++) {
          if (subviews[j].isEqual_(resolved.child)) {
            childIndex = j;
            break;
          }
        }
      }
      if (childIndex >= 0) {
        iconTargetsResolved++;
        directChildren.push(childIndex);
        if (childIndex < insertIndex) insertIndex = childIndex;
      }
      targetDiagnostics.push("iconList#" + i + "{childIndex=" + childIndex
        + ",chain=" + resolved.chain + (resolved.error ? ",error=" + resolved.error : "") + "}");
    }

    if (dock) {
      const resolvedDock = directChildUnderRoot(dock);
      let dockIndex = -1;
      if (resolvedDock.child) {
        for (let j = 0; j < subviews.length; j++) {
          if (subviews[j].isEqual_(resolvedDock.child)) {
            dockIndex = j;
            break;
          }
        }
      }
      if (dockIndex >= 0) {
        dockResolved = true;
        directChildren.push(dockIndex);
        if (dockIndex < insertIndex) insertIndex = dockIndex;
      }
      targetDiagnostics.push("dock{childIndex=" + dockIndex
        + ",chain=" + resolvedDock.chain + (resolvedDock.error ? ",error=" + resolvedDock.error : "") + "}");
    }

    if (iconTargetsResolved !== iconLists.length || !dockResolved || directChildren.length < iconLists.length
        || insertIndex >= subviews.length) {
      inventory.push("candidate#" + rootIndex + " rejected=protected-host-order-unresolved"
        + " iconTargetsResolved=" + iconTargetsResolved + "/" + iconLists.length
        + " dockResolved=" + dockResolved
        + " protectedChildren=" + directChildren.length
        + " targetPaths=[" + targetDiagnostics.join(" || ") + "]");
      continue;
    }

    // Fail closed unless every icon list (and the dock, when present) resolves
    // to a direct child of this exact root. Snow must be inserted behind all
    // of these protected content containers, not merely the first one found.
    let allTargetsStillPresent = true;
    for (let i = 0; i < directChildren.length; i++) {
      let found = false;
      for (let j = 0; j < subviews.length; j++) {
        try {
          if (subviews[j].isEqual_(directChildren[i])) { found = true; break; }
        } catch (_) {}
      }
      if (!found) { allTargetsStillPresent = false; break; }
    }
    if (!allTargetsStillPresent) {
      inventory.push("candidate#" + rootIndex + " rejected=protected-child-not-in-root-subviews");
      continue;
    }

    const childSummary = [];
    for (let i = 0; i < subviews.length && i < 14; i++) {
      try {
        childSummary.push(i + ":" + String(subviews[i]) + "@" + String(subviews[i].frame()));
      } catch (_) {}
    }
    const parentSummary = [];
    const ancestorChildrenSummary = [];
    let parent = root.superview();
    for (let depth = 0; parent && depth < 5; depth++) {
      try {
        parentSummary.push(String(parent) + "@" + String(parent.frame()));
        const siblings = parent.subviews();
        const siblingSummary = [];
        for (let i = 0; i < siblings.length && i < 12; i++) {
          try {
            siblingSummary.push(i + ":" + String(siblings[i]) + "@" + String(siblings[i].frame()));
          } catch (_) {}
        }
        ancestorChildrenSummary.push("depth=" + depth + ",count=" + siblings.length
          + ",children=[" + siblingSummary.join(" | ") + "]");
      } catch (_) {}
      parent = parent.superview();
    }

    inventory.push("root=" + String(root) + ",windowKey=true,bounds=" + String(bounds)
      + ",iconLists=" + iconLists.length + ",dock=" + !!dock
      + ",subviews=" + subviews.length + ",insertIndex=" + insertIndex
      + ",clips=" + !!root.clipsToBounds()
      + ",children=[" + childSummary.join(" | ") + "]"
      + ",parents=[" + parentSummary.join(" < ") + "]"
      + ",ancestorChildren=[" + ancestorChildrenSummary.join(" || ") + "]");
    selected = root;
    selectedBounds = bounds;
    selectedInsertIndex = insertIndex;
    selectedProtectedChildren = directChildren;
    note("SAFE_HOST_ORDER candidate=" + rootIndex
      + " iconListsResolved=" + iconTargetsResolved + "/" + iconLists.length
      + " dockResolved=" + dockResolved
      + " protectedChildren=" + directChildren.length
      + " insertIndex=" + insertIndex
      + " targetPaths=[" + targetDiagnostics.join(" || ") + "]");
    break;
  }

  if (!loggedWindowInventory && roots.length > 0) {
    note("Home Screen root candidates=" + roots.length + " " + inventory.join(" || "));
    loggedWindowInventory = true;
  }
  if (!selected) {
    if (!loggedNoEligibleWindow && roots.length > 0) {
      note("no eligible SBRootFolderView with visible key window and icon children; refusing fallback");
      loggedNoEligibleWindow = true;
    }
  } else {
    loggedNoEligibleWindow = false;
    note("selected SBRootFolderView; insertion index=" + selectedInsertIndex);
  }
  return selected ? {
    view: selected,
    bounds: selectedBounds,
    insertIndex: selectedInsertIndex,
    protectedChildren: selectedProtectedChildren
  } : null;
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
      note("remove flake animation safely #" + i + ": " + String(error));
    }
    try {
      view.removeFromSuperview();
    } catch (error) {
      note("detach flake safely #" + i + ": " + String(error));
    }
  }
  flakeViews = [];
  flakeAnimationLayers = [];
  flakeReady = false;
}

function directSubviewIndex(parentView, targetView) {
  const children = parentView.subviews();
  for (let i = 0; i < children.length; i++) {
    try { if (children[i].isEqual_(targetView)) return i; } catch (_) {}
  }
  return -1;
}

function verifySnowBehindProtectedChildren(hostView, snowView, insertIndex, protectedChildren) {
  const snowIndex = directSubviewIndex(hostView, snowView);
  if (snowIndex !== insertIndex) {
    throw new Error("snow-order-invalid:index=" + snowIndex + ",expected=" + insertIndex);
  }
  for (let i = 0; i < protectedChildren.length; i++) {
    const targetIndex = directSubviewIndex(hostView, protectedChildren[i]);
    if (targetIndex <= snowIndex) {
      throw new Error("protected-child-not-above-snow:target#" + i
        + ",index=" + targetIndex + ",snowIndex=" + snowIndex);
    }
  }
  return snowIndex;
}

function makeFlakes(hostView, hostBounds, insertIndex, protectedChildren) {
  try {
    const image = cls("UIImage").systemImageNamed_("snowflake");
    if (!image) {
      note("SF Symbol snowflake unavailable; no views attached");
      return false;
    }

    const whiteColor = cls("UIColor").whiteColor();
    const tinted = image.imageWithTintColor_(whiteColor);
    if (!tinted) {
      note("could not create tinted snowflake image; no views attached");
      return false;
    }

    const left = Number(hostBounds[0]) || 0;
    const top = Number(hostBounds[1]) || 0;
    const width = Number(hostBounds[2]);
    const height = Number(hostBounds[3]);
    if (!(width > 0) || !(height > 0)) return false;

    const point = cls("NSValue").valueWithCGPoint_;
    if (!point) {
      note("CGPoint NSValue unavailable; no views attached");
      return false;
    }
    if (!protectedChildren || protectedChildren.length === 0) {
      note("protected icon/dock children unavailable; refusing to attach snow");
      return false;
    }
    for (let i = 0; i < protectedChildren.length; i++) {
      const targetIndex = directSubviewIndex(hostView, protectedChildren[i]);
      if (targetIndex < 0 || targetIndex < insertIndex) {
        note("protected child moved before insertion; refusing to attach snow");
        return false;
      }
    }

    for (let i = 0; i < FLAKE_COUNT; i++) {
      const x = left + width * FLAKE_X[i];
      const y = top + height * FLAKE_Y[i];
      const drift = FLAKE_DRIFT[i];
      const yEnd = top + height + FLAKE_SIZE;
      let view = null;

      try {
        // Each flake gets its own UIImageView and CAKeyframeAnimation.
        // Starting at distributed vertical positions avoids a synchronized
        // clump while keeping every particle on the same proven host.
        view = cls("UIImageView").alloc().initWithImage_(tinted);
        if (!view) throw new Error("UIImageView creation failed");

        view.setBounds_([0, 0, FLAKE_SIZE, FLAKE_SIZE]);
        view.setCenter_([x, y]);
        view.setContentMode_(1); // UIViewContentModeScaleAspectFit
        view.setTintColor_(whiteColor);
        view.setUserInteractionEnabled_(false);
        view.setOpaque_(false);
        view.setBackgroundColor_(cls("UIColor").clearColor());
        view.setAlpha_(0.92);
        hostView.insertSubview_atIndex_(view, insertIndex);
        const verifiedIndex = verifySnowBehindProtectedChildren(
          hostView, view, insertIndex, protectedChildren
        );
        note("SNOW_ORDER_VERIFIED flake=" + i
          + " snowIndex=" + verifiedIndex
          + " protectedChildren=" + protectedChildren.length);

        const layer = view.layer();
        if (!layer) throw new Error("UIImageView backing layer unavailable");
        layer.setName_(FLAKE_NAME + "-" + i);
        layer.setMasksToBounds_(false);

        const animation = cls("CAKeyframeAnimation").animationWithKeyPath_("position");
        if (!animation) throw new Error("CAKeyframeAnimation unavailable");
        animation.setValues_([
          point([x, y]),
          point([x + drift, y + height * 0.50]),
          point([x + drift * 0.50, yEnd])
        ]);
        animation.setKeyTimes_([0, 0.5, 1]);
        animation.setCalculationMode_("linear");
        animation.setDuration_(FLAKE_DURATION[i]);
        animation.setRepeatCount_(1000000.0);
        animation.setRemovedOnCompletion_(false);
        animation.setFillMode_("forwards");
        layer.addAnimation_forKey_(animation, "snow-fall-loop");

        flakeViews.push(view);
        flakeAnimationLayers.push(layer);
      } catch (error) {
        if (view) {
          try { view.removeFromSuperview(); } catch (_) {}
        }
        throw new Error("flake #" + i + ": " + String(error));
      }
    }

    flakeReady = flakeViews.length === FLAKE_COUNT;
    if (!flakeReady) {
      removeFlakes();
      return false;
    }

    for (let i = 0; i < flakeViews.length; i++) {
      whenGone(flakeViews[i], "setHidden:", 1);
    }
    note("continuous snowfall attached; flakes=" + flakeViews.length
      + ", white UIImageViews, independent keyframes, duration range=8.4-11.3s");
    return true;
  } catch (error) {
    note("multi-flake creation failed; cleaning up: " + String(error));
    removeFlakes();
    return false;
  }
}

function attachOrRefresh(reason) {
  if (!running) return;
  try {
    const host = findHomeScreenHost();
    if (!host) {
      if (!loggedStart) note("no eligible Home Screen root view yet");
      loggedStart = true;
      return;
    }

    const rootView = host.view;
    const bounds = host.bounds;
    if (!bounds || bounds.length < 4) return;
    const signature = String(bounds) + "|index=" + host.insertIndex;
    const sameHost = attachedHostView && !!rootView.isEqual_(attachedHostView);
    if (sameHost && signature === attachedBoundsSignature && flakeViews.length === FLAKE_COUNT && flakeReady) return;

    removeFlakes();
    if (flakeViews.length > 0) {
      note("previous flakes still attached; postponing replacement until cleanup succeeds");
      return;
    }
    attachedHostView = rootView;
    attachedBoundsSignature = signature;
    makeFlakes(rootView, bounds, host.insertIndex, host.protectedChildren);
    loggedStart = true;
  } catch (error) {
    note("attach failed safely: " + String(error));
  }
}


function startPrototype() {
  running = true;
  attachOrRefresh("start");
  if (!windowWatcher) {
    watcherAttempts = 0;
    note("bounded host watcher started; interval=2s maxSamples=" + MAX_WATCHER_ATTEMPTS);
    windowWatcher = every(2, () => {
      watcherAttempts++;
      loggedWindowInventory = false;
      loggedNoEligibleWindow = false;
      note("watcher sample " + watcherAttempts + "/" + MAX_WATCHER_ATTEMPTS);
      attachOrRefresh("watcher");
      if (flakeReady) {
        const cancel = windowWatcher;
        windowWatcher = null;
        if (cancel) cancel();
        note("watcher stopped: eligible host and flake attached");
      } else if (watcherAttempts >= MAX_WATCHER_ATTEMPTS) {
        const cancel = windowWatcher;
        windowWatcher = null;
        if (cancel) cancel();
        note("watcher exhausted after " + watcherAttempts + " samples; no host accepted, no fallback used");
      }
    });
  }
}

function stopPrototype() {
  running = false;
  if (windowWatcher) {
    windowWatcher();
    windowWatcher = null;
  }
  flakeReady = false;
  removeFlakes();
  attachedHostView = null;
  attachedBoundsSignature = "";
  note("stopped; prototype layer removed");
}

note("script evaluated");
startPrototype();
onSwitch(on => {
  if (on) startPrototype();
  else stopPrototype();
});
