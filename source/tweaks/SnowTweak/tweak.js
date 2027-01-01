// SnowTweak — multi-flake keyframe snowfall prototype for Jinsb (proto.14 read-only compositor diagnostics).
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
  let selectedProtectedChildren = [];
  const inventory = [];

  // proto.13: keep the existing visibility/key-window gates, but require
  // every icon list and the dock (when present) to resolve unambiguously.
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
    const protectedChildren = [];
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
        protectedChildren.push(resolved.child);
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
        protectedChildren.push(resolvedDock.child);
        if (dockIndex < insertIndex) insertIndex = dockIndex;
      }
      targetDiagnostics.push("dock{childIndex=" + dockIndex
        + ",chain=" + resolvedDock.chain + (resolvedDock.error ? ",error=" + resolvedDock.error : "") + "}");
    }

    if (iconTargetsResolved !== iconLists.length || !dockResolved
        || insertIndex < 0 || insertIndex >= subviews.length
        || protectedChildren.length !== iconLists.length + (dock ? 1 : 0)) {
      inventory.push("candidate#" + rootIndex + " rejected=protected-host-ancestor-unresolved"
        + " iconTargetsResolved=" + iconTargetsResolved + "/" + iconLists.length
        + " dockResolved=" + dockResolved
        + " protectedChildren=" + protectedChildren.length
        + " targetPaths=[" + targetDiagnostics.join(" || ") + "]");
      continue;
    }

    // Verify every resolved direct child is still present and strictly above
    // the planned insertion point. Duplicate targets are harmless, but each
    // logical icon list must independently resolve to a real root child.
    let orderingValid = true;
    const protectedIndices = [];
    for (let i = 0; i < protectedChildren.length; i++) {
      let found = -1;
      for (let j = 0; j < subviews.length; j++) {
        try { if (subviews[j].isEqual_(protectedChildren[i])) { found = j; break; } } catch (_) {}
      }
      protectedIndices.push(found);
      if (found < 0 || found < insertIndex) orderingValid = false;
    }
    if (!orderingValid) {
      inventory.push("candidate#" + rootIndex + " rejected=protected-child-order-invalid"
        + " insertIndex=" + insertIndex + " protectedIndices=[" + protectedIndices.join(",") + "]"
        + " targetPaths=[" + targetDiagnostics.join(" || ") + "]");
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
    selectedProtectedChildren = protectedChildren;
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
  return selected ? { view: selected, bounds: selectedBounds, insertIndex: selectedInsertIndex,
    protectedChildren: selectedProtectedChildren } : null;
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
        flakeViews.push(view);

        // Read back the actual UIKit sibling order after insertion. If any
        // protected icon/dock child is missing or behind this flake, abort.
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
            throw new Error("protected icon/dock child ordering check failed: flake="
              + flakeIndex + " protected=" + protectedIndex);
          }
        }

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


// proto.11: read-only compositor / hierarchy sampler.
// It does not change view order, geometry, animation, tint, alpha, or window state.
let glassWatcher = null;
let glassSamples = 0;
let lastGlassSignature = "";

function glassSafe(label, fn) {
  try { return label + "=" + String(fn()); }
  catch (error) { return label + "=ERROR(" + String(error) + ")"; }
}

function glassViewChain(label, start, maxDepth) {
  if (!start) return label + "=nil";
  const out = [];
  let current = start;
  for (let depth = 0; current && depth < maxDepth; depth++) {
    const fields = [
      "d" + depth + ":" + String(current),
      glassSafe("frame", () => current.frame()),
      glassSafe("bounds", () => current.bounds()),
      glassSafe("hidden", () => current.isHidden()),
      glassSafe("alpha", () => current.alpha()),
      glassSafe("z", () => current.layer().zPosition())
    ];
    let parent = null;
    try { parent = current.superview(); } catch (error) {
      fields.push("superview=ERROR(" + String(error) + ")");
    }
    if (parent) {
      try {
        const siblings = parent.subviews();
        let index = -1;
        for (let i = 0; i < siblings.length; i++) {
          try { if (siblings[i].isEqual_(current)) { index = i; break; } } catch (_) {}
        }
        fields.push("siblingIndex=" + index + "/" + siblings.length);
        const siblingBrief = [];
        for (let i = 0; i < siblings.length && i < 64; i++) {
          try { siblingBrief.push(i + ":" + String(siblings[i])); } catch (_) {}
        }
        fields.push("siblings=[" + siblingBrief.join(" | ") + "]");
      } catch (error) {
        fields.push("siblings=ERROR(" + String(error) + ")");
      }
    } else {
      fields.push("superview=nil");
    }
    out.push(fields.join(","));
    current = parent;
  }
  let owner = null;
  try { owner = start.window(); } catch (_) {}
  if (owner) {
    out.push("OWNER " + glassWindowSummary(owner));
  } else {
    out.push("OWNER window=nil");
  }
  return label + "{" + out.join(" <- ") + "}";
}

function glassWindowSummary(window) {
  if (!window) return "nil";
  return [
    String(window),
    glassSafe("level", () => window.windowLevel()),
    glassSafe("hidden", () => window.isHidden()),
    glassSafe("key", () => window.isKeyWindow()),
    glassSafe("bounds", () => window.bounds()),
    glassSafe("subviews", () => window.subviews().length)
  ].join(",");
}

function glassDescendants(label, start, maxDepth, maxNodes) {
  if (!start) return label + "=nil";
  const out = [];
  const queue = [{ view: start, depth: 0, path: "root" }];
  let visited = 0;
  while (queue.length && visited < maxNodes) {
    const item = queue.shift();
    visited++;
    const view = item.view;
    let children = [];
    try { children = view.subviews(); } catch (error) {
      out.push(item.path + " " + String(view) + " children=ERROR(" + String(error) + ")");
      continue;
    }
    out.push(item.path + " depth=" + item.depth + " " + String(view)
      + " frame=" + glassSafe("frame", () => view.frame())
      + " hidden=" + glassSafe("hidden", () => view.isHidden())
      + " alpha=" + glassSafe("alpha", () => view.alpha())
      + " z=" + glassSafe("z", () => view.layer().zPosition())
      + " childCount=" + children.length);
    if (item.depth < maxDepth) {
      for (let i = 0; i < children.length && queue.length + visited < maxNodes; i++) {
        queue.push({ view: children[i], depth: item.depth + 1, path: item.path + "." + i });
      }
    }
  }
  return label + " visited=" + visited + " [" + out.join(" || ") + "]";
}

function glassAnimationSummary(index, view) {
  if (!view) return "ANIMATION#" + index + "=view-nil";
  try {
    const layer = view.layer();
    const animation = layer.animationForKey_("snow-fall-loop");
    if (!animation) return "ANIMATION#" + index + "=missing";
    const fields = [
      "keyPath=" + glassSafe("v", () => animation.keyPath()),
      "values=" + glassSafe("v", () => animation.values()),
      "keyTimes=" + glassSafe("v", () => animation.keyTimes()),
      "duration=" + glassSafe("v", () => animation.duration()),
      "beginTime=" + glassSafe("v", () => animation.beginTime()),
      "repeatCount=" + glassSafe("v", () => animation.repeatCount()),
      "repeatDuration=" + glassSafe("v", () => animation.repeatDuration()),
      "calculationMode=" + glassSafe("v", () => animation.calculationMode()),
      "removedOnCompletion=" + glassSafe("v", () => animation.isRemovedOnCompletion()),
      "fillMode=" + glassSafe("v", () => animation.fillMode())
    ];
    return "ANIMATION#" + index + " " + fields.join(",");
  } catch (error) {
    return "ANIMATION#" + index + "=ERROR(" + String(error) + ")";
  }
}

function sampleGlassHierarchy() {
  const records = [];
  const windows = views("UIWindow");
  records.push("WINDOWS count=" + windows.length);
  for (let i = 0; i < windows.length && i < 20; i++) {
    records.push("WINDOW#" + i + " " + glassWindowSummary(windows[i]));
    try {
      const children = windows[i].subviews();
      const brief = [];
      for (let j = 0; j < children.length && j < 64; j++) {
        try { brief.push(j + ":" + String(children[j]) + "@" + String(children[j].frame())); } catch (_) {}
      }
      records.push("WINDOW#" + i + " CHILDREN [" + brief.join(" | ") + "]");
    } catch (error) {
      records.push("WINDOW#" + i + " CHILDREN_ERROR " + String(error));
    }
  }

  const platterViews = views("SBFloatingDockPlatterView");
  records.push("DOCK_PLATTERS count=" + platterViews.length);
  for (let i = 0; i < platterViews.length && i < 8; i++) {
    records.push(glassViewChain("PLATTER#" + i, platterViews[i], 8));\n    records.push(glassDescendants("PLATTER_TREE#" + i, platterViews[i], 5, 64));
  }

  const folderViews = views("SBFolderView");
  records.push("FOLDER_VIEWS count=" + folderViews.length);
  for (let i = 0; i < folderViews.length && i < 8; i++) {
    records.push(glassViewChain("FOLDER#" + i, folderViews[i], 8));
  }

  const roots = views("SBRootFolderView");
  records.push("ROOT_VIEWS count=" + roots.length);
  for (let i = 0; i < roots.length && i < 4; i++) {
    records.push(glassViewChain("ROOT#" + i, roots[i], 7));
  }

  records.push("SNOW_VIEWS count=" + flakeViews.length);
  for (let i = 0; i < flakeViews.length && i < 8; i++) {
    records.push(glassViewChain("SNOW#" + i, flakeViews[i], 8));\n    records.push(glassAnimationSummary(i, flakeViews[i]));
  }
  return records.join("\n");
}

function startGlassDiagnostics() {
  if (glassWatcher) return;
  glassSamples = 0;
  lastGlassSignature = "";
  note("read-only compositor sampler started; full sibling indices, bounded platter subtree and animation readback; interval=2s maxSamples=30");
  glassWatcher = every(2, () => {
    glassSamples++;
    try {
      const snapshot = sampleGlassHierarchy();
      if (snapshot !== lastGlassSignature) {
        lastGlassSignature = snapshot;
        note("GLASS_HIERARCHY sample=" + glassSamples + "\n" + snapshot);
      }
    } catch (error) {
      note("GLASS_HIERARCHY sample=" + glassSamples + " failed safely: " + String(error));
    }
    if (glassSamples >= 30) {
      const cancel = glassWatcher;
      glassWatcher = null;
      if (cancel) cancel();
      note("read-only glass hierarchy sampler stopped after 30 samples");
    }
  });
}

function stopGlassDiagnostics() {
  if (glassWatcher) {
    const cancel = glassWatcher;
    glassWatcher = null;
    cancel();
  }
}

function startPrototype() {
  running = true;
  startGlassDiagnostics();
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
  stopGlassDiagnostics();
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
