// SnowTweak — multi-flake keyframe snowfall prototype for Jinsb (proto.13 strict host ordering).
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
        for (let i = 0; i < siblings.length && i < 10; i++) {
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

function sampleGlassHierarchy() {
  const records = [];
  const windows = views("UIWindow");
  records.push("WINDOWS count=" + windows.length);
  for (let i = 0; i < windows.length && i < 20; i++) {
    records.push("WINDOW#" + i + " " + glassWindowSummary(windows[i]));
    try {
      const children = windows[i].subviews();
      const brief = [];
      for (let j = 0; j < children.length && j < 12; j++) {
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
    records.push(glassViewChain("PLATTER#" + i, platterViews[i], 8));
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
    records.push(glassViewChain("SNOW#" + i, flakeViews[i], 8));
  }
  return records.join("\n");
}

function startGlassDiagnostics() {
  if (glassWatcher) return;
  glassSamples = 0;
  lastGlassSignature = "";
  note("read-only glass hierarchy sampler started; interval=2s maxSamples=30");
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

// ===== BEGIN PROBE2 v5 (read-only diagnostics; installed by apply_probe2_v5.js) =====
// Probe 2 — read-only sibling-order sampler.
// Deliberately installs NO lifecycle hooks.
//
// Revision (minimal, against the original 230-line file):
//   1. generation guard  — any stale timer closure is permanently dead
//   2. cancel handle normalization — function OR { cancel() }
//   3. cancel failure keeps the handle (never dropped early)
//   4. same() = strict reference equality + pointer identity fallback
//   5. three-part identity self-test, run once, fatal on failure
//   6. structure-only signature; full description printed only on change
//   7. full-screen candidate requires origin (0,0) AND screen size
//   8. device.width/height unit sanity (never silently trusted)
//   9. read-only: no hooks, no view/layer/animation/frame/alpha writes
//
// v3 (two-item minimal pass, no new hooks, no new behaviour):
//   A. signature now carries the parent's stable pointer identity and the
//      sibling pointer order, so a container moving 6 -> 0 must be visible
//      even when counts and indices happen to coincide.
//   B. device.size accepts portrait AND landscape point values; pixel values
//      stay out-of-range; an undecidable unit skips the full-screen scan.
//
// v4 (one-item minimal pass): pointer completeness is now a hard requirement.
//   A missing parent pointer, or a missing pointer on ANY sibling, is a fatal
//   identity fault: the sample is abandoned with
//   "PROBE2 FAILED identity-pointer-incomplete" and sampling stops. There is no
//   longer an order=na fallback that would silently downgrade the signature
//   and hide a real sibling reorder.
//
// v6 (one-item minimal pass): sample-error semantics.
//   A throwing sample is a diagnostic failure, not a structural observation. It is
//   reported as "PROBE2 sample=N SAMPLE-ERROR <exception>" on every occurrence, it
//   is never labelled changed=1, and it never enters lastSignature, so the next
//   good sample is still compared against the last real structure. The 30-sample
//   cap and the 2 s interval are unchanged.
//
// v5 (one-item minimal pass): a failed parent.subviews() read is also fatal.
//   Without the sibling list the order vector cannot be verified, so the sample
//   is abandoned with "PROBE2 FAILED sibling-order-unreadable" (carrying
//   parentIndex and the exception text) instead of reporting a plain
//   changed=0/1 that would claim a comparison that never happened.

const probe2 = (function () {
  let active = false;
  let cancelHandles = [];
  let sampleCount = 0;
  let lastSignature = "";
  let generation = 0;
  let selfTestState = 0; // 0 = pending, 1 = passed, 2 = failed

  const MAX_SAMPLES = 30;

  // Sanity window for POINT sizes on an iPhone-class screen
  // (e.g. 402 x 874 portrait, 874 x 402 landscape).
  // Orientation-independent: compare the short side and the long side, so both
  // portrait and landscape point values are accepted.
  // A pixel-space value (1206 x 2622) has short side 1206 > short max, so it is
  // reported as out-of-range and never used.
  const UNITS_SHORT_MIN = 280;
  const UNITS_SHORT_MAX = 620;
  const UNITS_LONG_MIN = 480;
  const UNITS_LONG_MAX = 1150;

  function safe(label, fn) {
    try { return label + "=" + String(fn()); }
    catch (e) { return label + "=ERROR(" + String(e) + ")"; }
  }

  // ---- read-only pointer identity -------------------------------------
  // UIView descriptions look like "<UIImageView: 0x1000076d016c280; ...>".
  // The first 0x token is the object itself; that string is stable for a
  // given object and is a usable identity key when isEqual_ is unavailable.
  function pointerOf(view) {
    try {
      const s = String(view);
      const m = /0x[0-9a-fA-F]+/.exec(s);
      return m ? m[0].toLowerCase() : "";
    } catch (_) {
      return "";
    }
  }

  // One resolver per sample: each proxy is formatted at most once, so the
  // sibling x flake cross-product does not explode into thousands of
  // description calls.
  function makePointerResolver() {
    const cache = new Map();
    return function resolve(view) {
      if (!view) return "";
      try {
        if (cache.has(view)) return cache.get(view);
        const ptr = pointerOf(view);
        cache.set(view, ptr);
        return ptr;
      } catch (_) {
        return "";
      }
    };
  }

  let resolvePointer = pointerOf;

  function same(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    try { if (a.isEqual_(b)) return true; } catch (_) {}
    const pa = resolvePointer(a);
    const pb = resolvePointer(b);
    return !!pa && !!pb && pa === pb;
  }

  function frameOf(view) {
    try {
      const f = view.frame();
      if (f && f.length >= 4)
        return [Number(f[0]), Number(f[1]), Number(f[2]), Number(f[3])];
    } catch (_) {}
    return null;
  }

  // Raw device values, a units verdict, and the point-size pairs that count as
  // "full screen" (portrait first, landscape second, both only when sane).
  // Never guesses: if the verdict is not "ok" the caller must skip the scan.
  function deviceSize() {
    const a = Number(device.width);
    const b = Number(device.height);
    const finite = isFinite(a) && isFinite(b) && a > 0 && b > 0;
    const shortSide = finite ? Math.min(a, b) : 0;
    const longSide = finite ? Math.max(a, b) : 0;
    const sane = finite
      && shortSide >= UNITS_SHORT_MIN && shortSide <= UNITS_SHORT_MAX
      && longSide >= UNITS_LONG_MIN && longSide <= UNITS_LONG_MAX;

    const units = sane ? "ok" : (finite ? "out-of-range" : "unavailable");
    const pairs = sane ? [[shortSide, longSide], [longSide, shortSide]] : [];

    return { a: a, b: b, finite: finite, units: units, pairs: pairs };
  }

  // A full-screen sibling must sit at the origin AND match one of the accepted
  // size pairs, so a paged-off sibling of identical size is not counted.
  function matchesScreen(f, pairs) {
    if (!f) return false;
    if (Math.abs(f[0]) > 1 || Math.abs(f[1]) > 1) return false;
    for (let i = 0; i < pairs.length; i++) {
      if (Math.abs(f[2] - pairs[i][0]) <= 2
          && Math.abs(f[3] - pairs[i][1]) <= 2) return true;
    }
    return false;
  }

  function describe(view, index) {
    const f = frameOf(view);
    return index + ":" + safe("object", () => String(view))
      + "@frame=" + (f ? f.join(",") : "unavailable")
      + "," + safe("hidden", () => view.isHidden())
      + "," + safe("alpha", () => view.alpha());
  }

  // ---- identity self-test (three independent groups) -------------------
  // A same(a, a) check proves nothing: both arguments are the same proxy.
  // These three checks exercise *separate* bridge calls that must still
  // resolve to the same / different underlying objects.
  function runIdentitySelfTest(liveFlakes, records, sig) {
    const first = liveFlakes[0];
    let parent = null;
    try { parent = first.superview(); } catch (_) {}

    const parts = [];
    let ok = true;

    // (1) same object reached through a different bridge path
    let roundTrip = -1;
    if (parent) {
      let sibs = [];
      try { sibs = parent.subviews(); } catch (_) {}
      for (let i = 0; i < sibs.length; i++) {
        if (same(first, sibs[i])) { roundTrip = i; break; }
      }
    }
    const checkCrossPath = roundTrip >= 0;
    parts.push("crossPathSame=" + checkCrossPath + "(index=" + roundTrip + ")");
    if (!checkCrossPath) ok = false;

    // (2) two different flakes must not compare equal
    if (liveFlakes.length >= 2) {
      const checkDistinct = !same(liveFlakes[0], liveFlakes[1]);
      parts.push("distinctFlakes=" + checkDistinct);
      if (!checkDistinct) ok = false;
    } else {
      parts.push("distinctFlakes=skipped(single-flake)");
    }

    // (3) two independent superview() calls must be the same object
    let p1 = null;
    let p2 = null;
    try { p1 = first.superview(); } catch (_) {}
    try { p2 = first.superview(); } catch (_) {}
    const checkStable = !!(p1 && p2 && same(p1, p2));
    parts.push("stableSuperview=" + checkStable);
    if (!checkStable) ok = false;

    records.push("IDENTITY_SELFTEST_BEGIN");
    records.push(parts.join(","));
    records.push("IDENTITY_SELFTEST_END ok=" + ok);
    return ok;
  }

  // ---- sampling -------------------------------------------------------
  function sample() {
    const records = [];
    const sig = [];
    const liveFlakes = [];

    resolvePointer = makePointerResolver();

    for (let i = 0; i < flakeViews.length; i++) {
      try {
        if (flakeViews[i] && flakeViews[i].superview())
          liveFlakes.push(flakeViews[i]);
      } catch (_) {}
    }

    const size = deviceSize();
    const unitsLabel = size.units;

    records.push("flakes=" + liveFlakes.length + "/" + flakeViews.length
      + ",devicePoints=" + safe("width", () => device.width)
      + "x" + safe("height", () => device.height)
      + ",deviceUnits=" + unitsLabel
      + ",screenPairs=" + (size.pairs.length
        ? size.pairs.map(function (pr) { return pr[0] + "x" + pr[1]; }).join("|")
        : "none"));

    sig.push("flakes=" + liveFlakes.length + "/" + flakeViews.length);
    sig.push("units=" + unitsLabel);

    if (!liveFlakes.length) {
      records.push("no-attached-flakes");
      sig.push("no-attached");
      return { sig: sig.join(","), detail: records.join("\n"), fatal: false };
    }

    if (selfTestState === 0) {
      const passed = runIdentitySelfTest(liveFlakes, records, sig);
      selfTestState = passed ? 1 : 2;
      if (!passed) {
        return {
          sig: "identity-selftest-failed",
          detail: records.join("\n"),
          fatal: true
        };
      }
    }

    // 身份自检状态是稳定字段，必须每次都在签名里，否则自检通过的那一采样
    // 会与后续采样产生一次假 changed=1。
    sig.push("identity=" + (selfTestState === 1 ? "ok" : "failed"));

    const parents = [];

    for (let i = 0; i < liveFlakes.length; i++) {
      let p = null;
      try { p = liveFlakes[i].superview(); } catch (_) {}

      let known = false;
      for (let j = 0; j < parents.length; j++)
        if (same(parents[j], p)) known = true;

      if (p && !known) parents.push(p);
    }

    records.push("distinctFlakeParents=" + parents.length);
    sig.push("parents=" + parents.length);

    for (let p = 0; p < parents.length; p++) {
      const parent = parents[p];
      let siblings = [];

      try {
        siblings = parent.subviews();
      } catch (e) {
        // A failed sibling read means the order vector cannot be verified at
        // all. Continuing would emit a plain changed=0/1 that claims structure
        // was compared when it never was, so this sample is abandoned.
        records.push("SIBLING_ORDER_UNREADABLE parentIndex=" + p
          + " error=" + String(e)
          + " siblingCount=unknown"
          + " parentObject=" + safe("object", () => String(parent)));
        return {
          sig: "sibling-order-unreadable",
          detail: records.join("\n"),
          fatal: true,
          reason: "sibling-order-unreadable"
        };
      }

      const parentFrame = frameOf(parent);

      records.push("PARENT#" + p + " "
        + safe("object", () => String(parent))
        + ",frame=" + (parentFrame ? parentFrame.join(",") : "unavailable")
        + ",siblingCount=" + siblings.length);

      const flakeIdx = [];

      for (let f = 0; f < liveFlakes.length; f++) {
        if (!same(liveFlakes[f].superview(), parent)) continue;

        let index = -1;
        for (let j = 0; j < siblings.length; j++) {
          if (same(siblings[j], liveFlakes[f])) {
            index = j;
            break;
          }
        }

        flakeIdx.push(index);
        records.push("FLAKE#" + f
          + " siblingIndex=" + index + "/" + siblings.length);
      }

      const fullScreen = [];

      if (size.units === "ok") {
        for (let j = 0; j < siblings.length; j++) {
          if (matchesScreen(frameOf(siblings[j]), size.pairs))
            fullScreen.push(j);
        }
        records.push("FULLSCREEN_SIBLING_INDICES=["
          + fullScreen.join(",") + "]");
      } else {
        records.push("FULLSCREEN_SIBLING_INDICES=skipped(device-units="
          + unitsLabel + ")");
      }

      // ---- structural signature ---------------------------------------
      // Only stable fields: the parent's pointer identity, the sibling pointer
      // order, the sibling count, the flake indices and the full-screen
      // candidate indices. Full String(view), frame, alpha, hidden and any
      // page index are dynamic and stay out of the signature.
      //
      // Pointer completeness is mandatory. A missing pointer makes the order
      // vector unverifiable, so the sample is abandoned instead of being
      // downgraded to a placeholder that could hide a real reorder.
      const parentPtr = resolvePointer(parent);

      if (!parentPtr) {
        records.push("IDENTITY_POINTER_INCOMPLETE reason=parent"
          + " parentIndex=" + p
          + " siblingCount=" + siblings.length);
        return {
          sig: "identity-pointer-incomplete",
          detail: records.join("\n"),
          fatal: true,
          reason: "identity-pointer-incomplete"
        };
      }

      const seq = [];
      let missingSibling = -1;

      for (let j = 0; j < siblings.length; j++) {
        const sPtr = resolvePointer(siblings[j]);
        if (!sPtr && missingSibling < 0) missingSibling = j;
        seq.push(sPtr);
      }

      if (missingSibling >= 0) {
        records.push("IDENTITY_POINTER_INCOMPLETE reason=sibling"
          + " missingIndex=" + missingSibling
          + " parentIndex=" + p
          + " siblingCount=" + siblings.length);
        return {
          sig: "identity-pointer-incomplete",
          detail: records.join("\n"),
          fatal: true,
          reason: "identity-pointer-incomplete"
        };
      }

      sig.push("p" + p + ":id=" + parentPtr);
      sig.push("p" + p + ":n=" + siblings.length);
      sig.push("p" + p + ":order=" + seq.join("/"));
      sig.push("p" + p + ":flake=" + flakeIdx.join("/"));
      sig.push("p" + p + ":fs=" + fullScreen.join("/"));

      // Include every sibling, up to 40.
      const siblingLines = [];

      for (let j = 0; j < siblings.length && j < 40; j++)
        siblingLines.push(describe(siblings[j], j));

      records.push("SIBLINGS_BEGIN\n"
        + siblingLines.join("\n") + "\nSIBLINGS_END");

      // Inspect children of each full-screen candidate.
      for (let k = 0; k < fullScreen.length && k < 8; k++) {
        const idx = fullScreen[k];
        const candidate = siblings[idx];

        let children = [];
        try { children = candidate.subviews(); } catch (_) {}

        const childLines = [];

        for (let c = 0; c < children.length && c < 20; c++)
          childLines.push(describe(children[c], c));

        records.push("FULLSCREEN_CANDIDATE#" + idx
          + " childrenCount=" + children.length
          + "\nCHILDREN_BEGIN\n"
          + childLines.join("\n")
          + "\nCHILDREN_END");
      }
    }

    return { sig: sig.join(","), detail: records.join("\n"), fatal: false };
  }

  // ---- driver ---------------------------------------------------------
  function tick(myGen) {
    if (!active || myGen !== generation) return;

    sampleCount++;

    let result = null;

    try {
      result = sample();
    } catch (e) {
      // Diagnostic failure, not a structural observation: empty signature so it can
      // never be mistaken for a stable structure, and an explicit error flag so the
      // driver never labels it changed=0/1.
      result = { sig: "", detail: String(e), fatal: false, error: true };
    }

    if (result.fatal) {
      stop();
      try {
        note("PROBE2 FAILED " + (result.reason || "identity-selftest-failed")
          + " sample=" + sampleCount + " gen=" + generation
          + "\n" + result.detail);
      } catch (_) {}
      return;
    }

    if (result.error) {
      try {
        note("PROBE2 sample=" + sampleCount + " SAMPLE-ERROR " + result.detail
          + " gen=" + generation);
      } catch (_) {}
      if (sampleCount >= MAX_SAMPLES) stop();
      return;
    }

    if (result.sig !== lastSignature) {
      lastSignature = result.sig;

      try {
        note("PROBE2 sample=" + sampleCount
          + " changed=1\n" + result.detail);
      } catch (_) {}
    } else {
      try {
        note("PROBE2 sample=" + sampleCount + " changed=0");
      } catch (_) {}
    }

    if (sampleCount >= MAX_SAMPLES) stop();
  }

  function normalizeCancel(handle) {
    if (typeof handle === "function") return handle;
    if (handle && typeof handle.cancel === "function") {
      return function () { handle.cancel(); };
    }
    return null;
  }

  function start() {
    if (active) return;

    generation++;
    const myGen = generation;

    active = true;
    sampleCount = 0;
    lastSignature = "";
    selfTestState = 0;

    try {
      const handle = every(2, function () { tick(myGen); });
      const cancel = normalizeCancel(handle);

      if (cancel) {
        cancelHandles.push(cancel);
        try {
          note("PROBE2 timer-started gen=" + myGen
            + " handleKind=" + (typeof handle === "function"
              ? "function" : "object.cancel")
            + " pending=" + cancelHandles.length);
        } catch (_) {}
      } else {
        active = false;
        try {
          note("PROBE2 timer-start-failed: unsupported cancel handle kind="
            + typeof handle + " gen=" + myGen);
        } catch (_) {}
      }
    } catch (e) {
      active = false;
      try {
        note("PROBE2 timer-start-failed: " + String(e) + " gen=" + myGen);
      } catch (_) {}
    }
  }

  function stop() {
    active = false;
    generation++; // any outstanding closure is dead from here on

    const pending = cancelHandles;
    cancelHandles = [];

    for (let i = 0; i < pending.length; i++) {
      try {
        pending[i]();
      } catch (e) {
        cancelHandles.push(pending[i]); // never drop a handle on failure
        try {
          note("PROBE2 timer-cancel-error: " + String(e) + "; handle kept");
        } catch (_) {}
      }
    }

    try {
      note("PROBE2 stop() gen=" + generation
        + " keptHandles=" + cancelHandles.length);
    } catch (_) {}
  }

  return { start: start, stop: stop };
})();
// ===== END PROBE2 v5 =====

// ===== BEGIN PROTO17 P0 (read-only sibling-order observation) =====
// Observation only. This block never mutates host state: it reads the view
// description, superview, subviews and frame, and it only writes log lines.
// Bounded window: 90 ticks at 2 s, then it stops itself.
//
// A sample is only a sample when all six flakes exist, are attached, and share
// one parent. Anything else is reported as its own state and is never folded
// into "healthy" or into a violation count:
//   flakes=6/6          a valid hierarchy sample
//   flakes=0/6          nobody attached yet: an absence, not evidence
//   flakes=k/6 (1..5)   a broken flake set: FAILED flake-incomplete, window stops
//
// Every field below is derived from the object description, which is the only
// read already proven on this device: folder UUID, currentPageIndex and
// contentVisibility all appear inside the SBRootFolderView description, so no
// unproven selector (folder(), currentPageIndex(), contentVisibility()) is used.
//
// v3 keeps three promises the earlier revisions only half made:
//
//   identity  A pointer is an identity only when it parses. Two unparsed values
//             are never compared and never count as "the same object": the tick
//             stops with FAILED identity-unavailable and names the object whose
//             identity could not be established.
//
//   location  Every bridge access carries its call site -- String(), superview(),
//             subviews(), frame(), list.length, list[i], f.length, f[i] and
//             Number(f[i]) -- so a thrown exception is reported once by tick()
//             as FAILED read-error with where=..., and the window stops. A legal
//             null, an empty object and an unavailable value stay distinct from
//             an exception and never stop the window.
//
//   cache     The contentVisibility child is revalidated against the container it
//             was resolved from on every tick. It is dropped when it no longer
//             belongs to that container, and when a replacement cannot be named
//             the tick reports visState=unknown instead of reusing the old value.
//             A container's child list is only scanned on (re)resolution, at most
//             VIS_RESOLVE_MAX times per container shape -- re-armed only by a
//             real transition -- so no tick can start an unbounded scan and no
//             tick can pay for one twice.
//
// state= is the container verdict (SILENCE / UNKNOWN / OBSERVE) and visState= is
// the visibility-cache verdict (ok / stale / unknown / none). They are reported
// separately on purpose: an unnamed container is not the same event as an
// unnamed visibility child.
//
// v4 adds three structural guarantees to that same promise set:
//
//   ceiling    A child list is only read when its length is a finite, non-negative
//              integer no larger than MAX_CHILDREN, and every proxied index read
//              is charged to the tick's call budget before it happens. A malformed
//              or oversized list is refused as a read failure -- never truncated
//              and then reported as a complete hierarchy.
//
//   structure  The cached visibility child is trusted only while the container's
//              whole member list is proved unchanged, member by member. A live
//              child says nothing about the siblings it was read next to, so a
//              container that gained, lost or replaced a child drops the cache and
//              reports visState=unknown and a SHAPE_BREAK line instead of reusing
//              the old value.
//
//   retries    Retries are bound to one structure era (container pointer plus a
//              structure sequence that only a real (re)capture advances): at most
//              VIS_RESOLVE_MAX per era. Churn can change which era is retried,
//              but never how many scans the window pays for.
//
//   budgets    Reading a container's subviews is three different acts, and each
//              has its own absolute window ledger: probing a sibling to decide
//              whether it is the container, re-checking the container's member
//              list against the baseline, and reading the container's children to
//              find the visibility child. readChildren() takes the kind and
//              charges that ledger before the bridge call, so no container
//              child-list read can happen off the books; an empty ledger degrades
//              the verdict to UNKNOWN instead of reading anyway: the kind is
//              validated, then the object, and only then is the slot spent. The
//              parent's own
//              sibling list is a fourth, separate read: exactly one per tick, so
//              MAX_TICKS bounds it by construction. The kind is a closed set -- a
//              missing, empty, null, undefined or misspelt kind is refused before
//              any read rather than charged to a fallback cap, and a read past a
//              spent cap is refused the same way.
const proto17 = (function () {
  let active = false;
  let cancelHandles = [];
  let generation = 0;
  let tickCount = 0;

  const MAX_TICKS = 90;
  const TICK_SECONDS = 2;
  const SILENCE_TICKS = 3;
  const NO_HOST_LIMIT = 10;
  const FLAKE_COUNT = 6;

  // Cost guard. One tick on the real device must stay far below this, and if a
  // single tick ever exceeds it the window stops instead of hammering the pump.
  const CALL_BUDGET = 128;

  // Hard ceiling on one child list. The device parent holds 11 children and the
  // icon container 3, so this is more than an order of magnitude of headroom. A
  // list that claims to be longer is refused before a single index is read: the
  // tick never silently reads a prefix and calls it the whole set.
  const MAX_CHILDREN = 256;

  // Container child-list scans are three different acts, so each has its own
  // absolute window ledger. A single "12 scans" number cannot cover all three at
  // once -- it charged only the visibility resolution and left candidate probes
  // and structure re-checks unbudgeted. Nothing ever pays back into a ledger
  // within a window: not an invalidation, not a re-resolution, not a transition.
  const SCAN_CANDIDATE_MAX = 12;   // sibling probes deciding "is this the container"
  const SCAN_SHAPE_MAX = MAX_TICKS; // member-list re-checks: at most one per tick
  const SCAN_VIS_MAX = 12;         // child reads locating the visibility child

  // A container whose visibility child cannot be named is retried at most this
  // many times; after that the negative verdict is cached per container shape so
  // that no later tick starts another child scan.
  const VIS_RESOLVE_MAX = 3;

  // A pointer is an identity only when it parses as a real address.
  const PTR_RE = /^0x[0-9a-f]{4,}$/;

  // Observation memory of the current epoch. Nothing here is ever written back
  // to the host.
  let epochOrder = "";
  let haveEpoch = false;

  let lastParent = "";
  let lastFolder = "";
  let lastPage = "?";
  let lastVis = "";
  let lastOrder = "";
  let lastFlakePtrs = "";
  let lastNonFlake = "";

  let violationStreak = 0;
  let totalViolations = 0;
  let silentTicks = 0;
  let noHostTicks = 0;
  let unknownTicks = 0;
  let unknownTotal = 0;
  let partialCount = 0;
  let epochs = 0;
  let selfTestState = 0; // 0 = pending, 1 = passed, 2 = failed

  // Read accounting, reported only.
  let callsThisTick = 0;
  let descThisTick = 0;
  let charsThisTick = 0;
  let subviewsThisTick = 0;
  let callsTotal = 0;
  let descTotal = 0;
  let charsTotal = 0;
  let subviewsTotal = 0;
  let peakCalls = 0;

  // Container cache: resolved once per epoch and invalidated as soon as the
  // cached object stops being one of the parent's children.
  let containerPtr = "";
  let containerView = null;

  // Visibility-child cache: revalidated every tick, never trusted on the
  // strength of an old pointer.
  let visKid = null;
  let visResolved = false;
  let visUnknownTicks = 0;
  let unresolvedKey = "";

  // Retry ledger. A structure era is one container pointer plus one structure
  // sequence; the sequence only moves when a structure is captured or dropped, so
  // attempts cannot be reset by merely failing again.
  let structureSeq = 0;
  let visEraAttempts = 0;
  let visGiveUpEra = "";

  // One ledger per scan kind. readChildren() charges it before the bridge call;
  // the call sites gate on it first, so an exhausted ledger turns into UNKNOWN
  // rather than an extra read.
  const scanLedger = { parent: 0, candidate: 0, shape: 0, vis: 0 };
  let candExhausted = false;
  let shapeExhausted = false;
  let visExhausted = false;

  // Structure baseline: the container's own member list at the moment the
  // visibility child was found, and where in that list it sat.
  let shapeKids = [];
  let shapePtrs = [];
  let shapeIndex = -1;
  let shapeCaptured = false;
  let shapeBreaks = 0;

  function note17(message) {
    try { note("PROTO17 " + message); } catch (_) {}
  }

  // ---- read primitives -------------------------------------------------
  // Four outcomes are kept apart on purpose, and only two of them stop the
  // window:
  //   empty object         a missing or cleared proxy: reported as a slot state
  //   unavailable value    a legal read that cannot answer: reported as such
  //   call exception       a real bridge failure: located, re-thrown, stops
  //   unusable identity    no parseable pointer: located, re-thrown, stops
  function readFailure(where, e) {
    const err = new Error(where + ": " + String(e));
    err.proto17Where = where;
    return err;
  }

  function identityFailure(where, objectName) {
    const err = new Error(where + ": no usable identity pointer for " + objectName);
    err.proto17Where = where;
    err.proto17Object = objectName;
    err.proto17Identity = true;
    return err;
  }

  function chargeCall() {
    callsThisTick++;
    if (callsThisTick > CALL_BUDGET) {
      const err = new Error("read-budget-exceeded calls=" + callsThisTick
        + " budget=" + CALL_BUDGET);
      err.proto17Budget = true;
      throw err;
    }
  }

  function textOf(view, where) {
    if (!view) return ""; // empty object, not an error
    chargeCall();
    descThisTick++;
    let text = "";
    try {
      text = String(view);
    } catch (e) {
      throw readFailure(where || "String(view)", e);
    }
    charsThisTick += text.length;
    return text;
  }

  // A null superview is a legal answer and means "not attached". A throw is a
  // bridge failure and must not be folded into that answer.
  function parentOf(view, where) {
    if (!view) return null;
    chargeCall();
    try {
      const p = view.superview();
      return p || null;
    } catch (e) {
      throw readFailure(where || "superview", e);
    }
  }

  // A length is usable only as a finite, non-negative integer. Everything else is
  // named, because "128.7 children" and "NaN children" are not an empty list and
  // must never be rounded into one.
  function lengthKind(n) {
    if (typeof n !== "number") return "not-a-number";
    if (n !== n) return "nan";
    if (!isFinite(n)) return "infinite";
    if (n !== Math.floor(n)) return "fractional";
    if (n < 0) return "negative";
    return "ok";
  }

  // The scan kinds are a closed set. There is no default budget: a read whose kind
  // is missing, empty, null, undefined or misspelt is a code defect, and it is
  // refused before any bridge call instead of being charged to some fallback cap.
  // (v5 let an unkinded read return early here without touching a ledger, and it
  // treated any unrecognised string as the parent cap.)
  const SCAN_CAP = {
    parent: MAX_TICKS,
    candidate: SCAN_CANDIDATE_MAX,
    shape: SCAN_SHAPE_MAX,
    vis: SCAN_VIS_MAX
  };

  function describeKind(scanKind) {
    if (scanKind === undefined) return "undefined";
    if (scanKind === null) return "null";
    if (typeof scanKind === "string") return '"' + scanKind + '"';
    return typeof scanKind + ":" + String(scanKind);
  }

  function scanKindFailure(detail) {
    const err = new Error("scan-kind " + detail);
    err.proto17Where = "readChildren(scanKind)";
    err.proto17Object = detail;
    err.proto17ScanKind = true;
    return err;
  }

  function scanCapFor(scanKind) {
    if (typeof scanKind !== "string" || scanKind === "") {
      throw scanKindFailure("missing kind=" + describeKind(scanKind));
    }
    if (!Object.prototype.hasOwnProperty.call(SCAN_CAP, scanKind)) {
      throw scanKindFailure("unknown kind=" + describeKind(scanKind));
    }
    return SCAN_CAP[scanKind];
  }

  // Every container child-list read declares its kind and is charged before the
  // bridge call. The kind check comes first, so an unkinded read throws before
  // `view` is even inspected, let alone read. Call sites gate on the ledger first,
  // so reaching a cap here is a code defect rather than a device condition: it is
  // reported and stops the window instead of reading past a declared budget.
  function chargeScan(scanKind, base, cap) {
    const limit = cap === undefined ? scanCapFor(scanKind) : cap;
    if (scanLedger[scanKind] >= limit) {
      const err = new Error(base + ": scan-overrun kind=" + scanKind
        + " scans=" + scanLedger[scanKind] + " cap=" + limit);
      err.proto17Where = base;
      err.proto17Scan = true;
      throw err;
    }
    scanLedger[scanKind]++;
  }

  function readChildren(view, where, scanKind) {
    const base = where || "subviews";
    // Order matters: the kind is validated first, then the object is checked,
    // and only an accepted object spends a scan. A null view with a bad kind is
    // therefore a scan-kind defect, and a null view costs nothing at all -- no
    // slot is spent until the object has passed its check. (A view whose
    // subviews() then throws has spent its slot: that is a real read attempt.)
    const cap = scanCapFor(scanKind);
    if (!view) throw readFailure(base, "empty object");
    chargeScan(scanKind, base, cap);
    chargeCall();
    let list = null;
    try {
      list = view.subviews();
    } catch (e) {
      throw readFailure(base, e);
    }
    if (!list) throw readFailure(base, "unavailable");
    chargeCall();
    let n = -1;
    try {
      n = list.length; // a proxied length may throw, and that is not "empty"
    } catch (e) {
      throw readFailure(base + ".length", e);
    }
    const lenKind = lengthKind(n);
    if (lenKind !== "ok") {
      throw readFailure(base + ".length", lenKind + " length=" + String(n));
    }
    if (n > MAX_CHILDREN) {
      // Refused, not truncated: a prefix of a list is not the list, so no
      // hierarchy verdict may be drawn from it.
      throw readFailure(base + ".length",
        "over-cap length=" + n + " cap=" + MAX_CHILDREN);
    }
    subviewsThisTick++;
    const out = [];
    for (let i = 0; i < n; i++) {
      chargeCall(); // every proxied index read is paid for, before it happens
      let child = null;
      try {
        child = list[i]; // indexed access is its own call site
      } catch (e) {
        throw readFailure(base + "[" + i + "]", e);
      }
      out.push(child);
    }
    return out;
  }

  function frameOf(view, where) {
    if (!view) return null;
    const base = where || "frame";
    chargeCall();
    let f = null;
    try {
      f = view.frame();
    } catch (e) {
      throw readFailure(base, e);
    }
    if (!f) return null; // unavailable: a legal non-answer
    let n = -1;
    try {
      n = f.length;
    } catch (e) {
      throw readFailure(base + ".length", e);
    }
    if (typeof n !== "number" || n < 4) return null;
    const out = [];
    for (let i = 0; i < 4; i++) {
      let raw = null;
      try {
        raw = f[i];
      } catch (e) {
        throw readFailure(base + "[" + i + "]", e);
      }
      let num = NaN;
      try {
        num = Number(raw); // a boxed value with a throwing valueOf lands here
      } catch (e) {
        throw readFailure("Number(" + base + "[" + i + "])", e);
      }
      if (!isFinite(num)) return null; // unavailable value, never an exception
      out.push(num);
    }
    return out;
  }

  function ptrIn(text) {
    const m = /0x[0-9a-fA-F]+/.exec(text || "");
    return m ? m[0].toLowerCase() : "";
  }

  // Identity is only ever claimed between two parsed pointers.
  function requirePtr(text, where, objectName) {
    const p = ptrIn(text);
    if (!p || !PTR_RE.test(p)) throw identityFailure(where, objectName);
    return p;
  }

  // Two empty or missing pointers are never the same object.
  function samePtr(a, b) {
    return !!a && !!b && a === b;
  }

  // Dropping the cache and its structure baseline is one event: the next tick has
  // to re-read the structure instead of comparing against a baseline that no
  // longer holds. A drop that is caused by a real structure change advances the
  // era, and only that resets the per-era attempt counter; a plain failed read
  // leaves the era and the counter alone, so failures accumulate instead of
  // refreshing themselves.
  function dropShape(advanceEra) {
    visKid = null;
    visResolved = false;
    shapeKids = [];
    shapePtrs = [];
    shapeIndex = -1;
    shapeCaptured = false;
    if (advanceEra) {
      structureSeq++;
      visEraAttempts = 0;
    }
  }

  function classIn(text) {
    const m = /^<([^:;>]+)/.exec(text || "");
    return m ? m[1] : "?";
  }

  function folderIn(text) {
    const m = /uniqueIdentifier:\s*([0-9A-Fa-f-]{8,})/.exec(text || "");
    return m ? m[1] : "?";
  }

  function pageIn(text) {
    const m = /currentPageIndex:\s*(-?\d+)/.exec(text || "");
    return m ? m[1] : "?";
  }

  // contentVisibility is printed by the icon scroll view, one of the container's
  // children. Which child prints it is resolved on (re)resolution and cached,
  // then revalidated every tick.
  function visibilityIn(text) {
    const re = /contentVisibility:\s*([A-Za-z]+)/g;
    const seen = [];
    let m = re.exec(text || "");
    while (m) {
      if (seen.indexOf(m[1]) < 0) seen.push(m[1]);
      m = re.exec(text || "");
    }
    return seen.length ? seen.join("|") : "?";
  }

  // The icon content container is a sibling that owns both an icon scroll view
  // and the dock view. Identified by the class names of its children, never by
  // index, because the defect under study is exactly that its index moves.
  function looksLikeContainer(view) {
    const kids = readChildren(view, "subviews(candidate)", "candidate");
    let icon = false;
    let dock = false;
    for (let i = 0; i < kids.length; i++) {
      const name = classIn(textOf(kids[i], "String(candidateChild#" + i + ")"));
      if (name.indexOf("IconScrollView") >= 0 || name.indexOf("IconContent") >= 0) icon = true;
      if (name.indexOf("DockView") >= 0) dock = true;
    }
    return icon && dock;
  }

  function orderName(fIdx) {
    const pairs = [];
    for (let i = 0; i < fIdx.length; i++) pairs.push([fIdx[i], i]);
    pairs.sort(function (a, b) { return a[0] - b[0]; });
    let s = "";
    for (let i = 0; i < pairs.length; i++) s += "f" + pairs[i][1];
    return s;
  }

  function contiguous(fIdx) {
    if (fIdx.length !== FLAKE_COUNT) return false;
    let min = fIdx[0];
    let max = fIdx[0];
    for (let i = 1; i < fIdx.length; i++) {
      if (fIdx[i] < min) min = fIdx[i];
      if (fIdx[i] > max) max = fIdx[i];
    }
    return (max - min) === FLAKE_COUNT - 1;
  }

  function dumpSiblings(records, label, siblings, fIdx, containerP, ptrAt) {
    records.push("SIBLINGS_BEGIN " + label + " count=" + siblings.length);
    for (let j = 0; j < siblings.length; j++) {
      const p = ptrAt(j);
      let role = "other";
      if (fIdx.indexOf(j) >= 0) role = "flake";
      else if (containerP && p === containerP) role = "container";
      const f = frameOf(siblings[j], "frame(sibling#" + j + ")");
      records.push("  " + j + ":role=" + role + ",ptr=" + p
        + ",class=" + classIn(textOf(siblings[j], "String(sibling#" + j + ")"))
        + ",frame=" + (f ? f.join(",") : "unavailable"));
    }
    records.push("SIBLINGS_END");
  }

  // ---- identity self-test, run once per start -------------------------
  // Two independent superview() calls must resolve to the same object, and the
  // same object must be reachable from its parent's child list. A same(a, a)
  // check alone would prove nothing.
  function runSelfTest(first, siblings, ptrAt) {
    const p1 = parentOf(first, "superview(selftest#1)");
    const p2 = parentOf(first, "superview(selftest#2)");
    const ptr1 = p1
      ? requirePtr(textOf(p1, "String(selftest#1)"), "String(selftest#1)", "selftest#1 parent")
      : "";
    const ptr2 = p2
      ? requirePtr(textOf(p2, "String(selftest#2)"), "String(selftest#2)", "selftest#2 parent")
      : "";
    const stable = samePtr(ptr1, ptr2);
    const selfPtr = requirePtr(textOf(first, "String(selftest#self)"),
      "String(selftest#self)", "selftest#self");
    let roundTrip = -1;
    for (let j = 0; j < siblings.length; j++) {
      if (samePtr(ptrAt(j), selfPtr)) { roundTrip = j; break; }
    }
    const ok = stable && roundTrip >= 0;
    const line = "IDENTITY_SELFTEST stableSuperview=" + (stable ? 1 : 0)
      + " crossPathSame=" + (roundTrip >= 0 ? 1 : 0)
      + "(index=" + roundTrip + ")";
    return { ok: ok, line: line };
  }

  // ---- one observation pass (pure read) -------------------------------
  function observe() {
    const records = [];
    const textCache = new Map();

    function textCached(view, where) {
      if (!view) return "";
      if (textCache.has(view)) return textCache.get(view);
      const t = textOf(view, where);
      textCache.set(view, t);
      return t;
    }

    // A structure era is one container pointer plus one structure sequence. The
    // sequence only moves when a structure is dropped, so a failed attempt in an
    // unchanged structure lands in the same era and the counter keeps climbing.
    function eraKeyFor() {
      if (!containerPtr) return "";
      return containerPtr + "#" + structureSeq;
    }

    // Remember the container's own member list, member by member, at the moment
    // the visibility child was found. Wrappers are kept as well as pointers: a
    // wrapper that still answers `===` costs no bridge call at all, and a fresh
    // wrapper is settled by comparing the parsed address.
    function captureShape(kids, visIndex) {
      shapeKids = kids.slice();
      shapePtrs = [];
      for (let i = 0; i < kids.length; i++) {
        shapePtrs.push(ptrIn(textCached(kids[i], "String(containerChild#" + i + ")")));
      }
      shapeIndex = visIndex;
      shapeCaptured = true;
    }

    // "" means the live member list is provably the cached one. Anything else is
    // the reason it is not -- and "cannot be proved" is reported as a reason, not
    // as agreement.
    function shapeDiff(kids) {
      if (!shapeCaptured) return "no-baseline";
      if (kids.length !== shapeKids.length) {
        return "count-changed cached=" + shapeKids.length + " live=" + kids.length;
      }
      for (let i = 0; i < kids.length; i++) {
        if (kids[i] === shapeKids[i]) continue; // same wrapper, same object
        const p = ptrIn(textCached(kids[i], "String(containerChild#" + i + ")"));
        if (!p) return "member-unproven#" + i;
        if (!samePtr(p, shapePtrs[i])) return "member-changed#" + i;
      }
      return "";
    }

    // ---- flake set integrity -------------------------------------------
    let declared = 0;
    try {
      declared = flakeViews.length;
    } catch (e) {
      throw readFailure("flakeViews.length", e);
    }
    if (declared !== FLAKE_COUNT) {
      return {
        incomplete: true,
        reason: "flake-set-incomplete",
        detail: "declared=" + declared + " expected=" + FLAKE_COUNT
      };
    }

    const slots = [];
    const liveFlakes = [];
    const livePtrs = [];
    const liveIds = [];
    let emptyCount = 0;

    for (let i = 0; i < FLAKE_COUNT; i++) {
      let v = null;
      try {
        v = flakeViews[i] || null;
      } catch (e) {
        throw readFailure("flakeViews[" + i + "]", e);
      }
      if (!v) { slots.push(i + ":empty"); emptyCount++; continue; }
      const p = parentOf(v, "superview(flake#" + i + ")");
      if (!p) { slots.push(i + ":detached"); continue; }
      slots.push(i + ":ok");
      liveFlakes.push(v);
      livePtrs.push(requirePtr(textCached(v, "String(flake#" + i + ")"),
        "String(flake#" + i + ")", "flake#" + i));
      liveIds.push(i);
    }

    // A slot with no object at all means the set was never built: that is a
    // build error, never a wait state.
    if (emptyCount > 0) {
      return {
        incomplete: true,
        reason: "flake-slot-empty",
        detail: "empty=" + emptyCount + " slots=[" + slots.join(",") + "]"
      };
    }

    // Nobody attached yet: an absence. Reported, waited on, never counted as a
    // violation and never used as a hierarchy sample.
    if (liveFlakes.length === 0) {
      return {
        absent: true,
        detail: "flakes=0/" + FLAKE_COUNT + " all-unattached slots=["
          + slots.join(",") + "]"
      };
    }

    // Anything between 0 and 6 is a partially attached set. It cannot answer the
    // question this observer exists to answer, so it is a hard stop rather than
    // a quiet tick: a partial set must never look like a normal sample.
    if (liveFlakes.length < FLAKE_COUNT) {
      partialCount++;
      return {
        incomplete: true,
        reason: "flake-partial-attached",
        detail: "flakes=" + liveFlakes.length + "/" + FLAKE_COUNT
          + " attached=[" + liveIds.join(",") + "] slots=["
          + slots.join(",") + "]"
      };
    }

    const parent = parentOf(liveFlakes[0], "superview(flake#0)");
    const parentText = textCached(parent, "String(parent)");
    const parentPtr = requirePtr(parentText, "String(parent)", "parent");

    // Identity contradiction: six objects, but they no longer share one parent.
    // This is a real error, not an event, so it stops the window.
    for (let i = 1; i < liveFlakes.length; i++) {
      const other = parentOf(liveFlakes[i], "superview(flake#" + i + ")");
      let sameParent = false;
      let otherPtr = "";
      if (other && other === parent) {
        // Same wrapper object is the cheap proof; a different wrapper still has
        // to be proved by its pointer, because jinsb may hand out a fresh one.
        sameParent = true;
        otherPtr = parentPtr;
      } else if (other) {
        otherPtr = requirePtr(textCached(other, "String(parent#" + i + ")"),
          "String(parent#" + i + ")", "parent#" + i);
        sameParent = samePtr(otherPtr, parentPtr);
      }
      if (!sameParent) {
        return {
          inconsistent: true,
          reason: "flakes-share-different-parents",
          detail: "flake#" + i + " parent=" + (otherPtr || "none")
            + " flake#0 parent=" + parentPtr
        };
      }
    }

    const siblings = readChildren(parent, "subviews(parent)", "parent");

    function ptrAt(j) {
      const where = "String(sibling#" + j + ")";
      return requirePtr(textCached(siblings[j], where), where, "sibling#" + j);
    }

    const fIdx = [];
    for (let i = 0; i < liveFlakes.length; i++) {
      let at = -1;
      for (let j = 0; j < siblings.length; j++) {
        if (samePtr(ptrAt(j), livePtrs[i])) { at = j; break; }
      }
      if (at < 0) {
        return {
          inconsistent: true,
          reason: "flake-missing-from-parent-siblings",
          detail: "flake#" + liveIds[i] + " ptr=" + livePtrs[i]
            + " siblingCount=" + siblings.length
        };
      }
      fIdx.push(at);
    }

    for (let a = 0; a < fIdx.length; a++) {
      for (let b = a + 1; b < fIdx.length; b++) {
        if (fIdx[a] === fIdx[b]) {
          return {
            inconsistent: true,
            reason: "duplicate-sibling-slot",
            detail: "index " + fIdx[a] + " claimed by flake#" + a + " and flake#" + b
          };
        }
      }
    }

    const nonFlake = [];
    for (let j = 0; j < siblings.length; j++) {
      if (fIdx.indexOf(j) >= 0) continue;
      nonFlake.push(ptrAt(j));
    }

    if (selfTestState === 0) {
      const st = runSelfTest(liveFlakes[0], siblings, ptrAt);
      selfTestState = st.ok ? 1 : 2;
      records.push(st.line);
      if (!st.ok) {
        return {
          inconsistent: true,
          reason: "identity-selftest-failed",
          detail: st.line
        };
      }
    }

    // ---- container: cached, re-resolved on invalidation or ambiguity ----
    let containerOk = false;
    if (containerPtr) {
      for (let j = 0; j < siblings.length; j++) {
        if (samePtr(ptrAt(j), containerPtr)) { containerOk = true; break; }
      }
    }
    const siblingKey = siblings.length + ":" + nonFlake.join(",");
    if (containerOk) {
      unresolvedKey = "";
    } else if (unresolvedKey !== siblingKey) {
      let found = null;
      let foundCount = 0;
      let candBlocked = false;
      for (let j = 0; j < siblings.length; j++) {
        const p = ptrAt(j);
        if (livePtrs.indexOf(p) >= 0) continue;
        // Cheap pre-filter on the already cached description: only a plain view
        // is worth a child scan. A container of another class would simply be
        // reported as UNKNOWN, never as healthy.
        if (classIn(textCached(siblings[j], "String(candidate)")) !== "UIView") continue;
        // A candidate probe reads that sibling's children, so it draws from its
        // own ledger. Once spent, no sibling is probed and no container is
        // claimed: half a probe is not a verdict.
        if (scanLedger.candidate >= SCAN_CANDIDATE_MAX) { candBlocked = true; break; }
        if (!looksLikeContainer(siblings[j])) continue;
        foundCount++;
        found = siblings[j];
      }
      if (candBlocked) {
        containerView = null;
        containerPtr = "";
        dropShape(true);
        unresolvedKey = siblingKey;
        if (!candExhausted) {
          candExhausted = true;
          records.push("CANDIDATE_SCAN_BUDGET_EXHAUSTED tick=" + tickCount
            + " probes=" + scanLedger.candidate + "/" + SCAN_CANDIDATE_MAX
            + "; no container is claimed for this sibling set");
        }
      } else {
        containerView = (foundCount === 1) ? found : null;
        containerPtr = found ? requirePtr(textCached(found, "String(container)"),
          "String(container)", "container") : "";
        // The visibility cache and its structure baseline belong to the old
        // container, so neither can survive. A new container is a new era.
        dropShape(true);
        unresolvedKey = (foundCount === 1) ? "" : siblingKey;
        if (foundCount > 1) {
          containerPtr = "";
          dropShape(true);
          records.push("CONTAINER_AMBIGUOUS candidates=" + foundCount
            + "; belowC is reported as unknown, verdict cached for this sibling set");
        }
      }
    }

    // ---- visibility child: revalidated every tick ----------------------
    // A cached pointer proves nothing by itself: the child must still belong to
    // this container right now. The container's own pointer staying in the
    // sibling list is not evidence about the container's internals.
    let vis = "?";
    let visState = "none";
    let shapeState = "none";
    let shapeBlocked = false;

    if (containerView && containerPtr) {
      if (visKid) {
        let vp = null;
        let vpPtr = "";
        let checkError = null;
        try {
          vp = parentOf(visKid, "superview(visChild)");
          if (vp && vp === containerView) {
            vpPtr = containerPtr; // same wrapper: no extra description read
          } else if (vp) {
            vpPtr = requirePtr(textCached(vp, "String(visChild.parent)"),
              "String(visChild.parent)", "visChild.parent");
          }
        } catch (e) {
          checkError = e;
        }
        if (checkError) {
          // Drop the cache before the failure reaches tick(): a stale child is
          // never kept across a failed validation.
          dropShape(true);
          throw checkError;
        }
        if (!samePtr(vpPtr, containerPtr)) {
          records.push("VIS_CACHE_INVALID tick=" + tickCount
            + " reason=" + (vp ? "superview-changed" : "detached")
            + " container=" + containerPtr + " oldChild=" + (vpPtr || "none"));
          dropShape(true);
          visState = "stale";
          shapeState = "broken";
        }
      }

      // ---- structure guard ----------------------------------------------
      // The child still hanging off this container proves nothing about the
      // siblings it was read next to. The container's whole member list has to
      // match the one the value came from: a list that gained, lost, reordered or
      // replaced a member is a different structure, and the cached value dies
      // with it rather than being carried across.
      if (visKid && shapeCaptured) {
        if (scanLedger.shape >= SCAN_SHAPE_MAX) {
          // The re-check ledger is spent. A cached value that can no longer be
          // tied to a structure is not presented as current, and the container's
          // children are not read again in this window.
          shapeExhausted = true;
          shapeBlocked = true;
          shapeState = "unverifiable";
          records.push("SHAPE_SCAN_BUDGET_EXHAUSTED tick=" + tickCount
            + " checks=" + scanLedger.shape + "/" + SCAN_SHAPE_MAX
            + "; container members are no longer re-checked in this window");
        } else {
          const live = readChildren(containerView, "subviews(container.shape)", "shape");
          const diff = shapeDiff(live);
          if (diff) {
            shapeBreaks++;
            records.push("SHAPE_BREAK tick=" + tickCount + " reason=" + diff
              + " container=" + containerPtr + " cached=" + shapeKids.length
              + " live=" + live.length + " era=" + structureSeq);
            dropShape(true);
            visState = "stale";
            shapeState = "broken";
          } else {
            shapeState = "ok";
          }
        }
      }

      if (visResolved && visKid && !shapeBlocked) {
        vis = visibilityIn(textCached(visKid, "String(visChild)"));
        visState = "ok";
        if (shapeState === "none") shapeState = "ok";
      } else if (shapeBlocked) {
        // Structure cannot be re-checked any more, so the cached value has no
        // proven structure to stand on.
        visState = "unknown";
        visUnknownTicks++;
      } else if (visExhausted || scanLedger.vis >= SCAN_VIS_MAX) {
        // The visibility-resolution ledger is spent. No further child read
        // happens, and no old value is presented as if it were current.
        if (!visExhausted) {
          visExhausted = true;
          records.push("VIS_SCAN_BUDGET_EXHAUSTED tick=" + tickCount
            + " scans=" + scanLedger.vis + "/" + SCAN_VIS_MAX
            + "; the container's children are not read again in this window");
        }
        visState = "unknown";
        visUnknownTicks++;
      } else {
        const era = eraKeyFor();
        if (visGiveUpEra === era) {
          // Already known unnameable for this structure: no scan, no silent reuse
          // of an older value.
          visState = "unknown";
          visUnknownTicks++;
        } else {
          visEraAttempts++;
          const kids = readChildren(containerView, "subviews(container)", "vis");
          let found = null;
          let foundValue = "";
          let foundIndex = -1;
          let matches = 0;
          let disagree = false;
          for (let i = 0; i < kids.length && i < 3; i++) {
            const value = visibilityIn(textOf(kids[i], "String(containerChild#" + i + ")"));
            if (value === "?") continue;
            matches++;
            if (!found) { found = kids[i]; foundValue = value; foundIndex = i; }
            else if (value !== foundValue) { disagree = true; } // no verdict on a split
          }
          if (found && !disagree) {
            visKid = found;
            vis = foundValue;
            visResolved = true;
            captureShape(kids, foundIndex);
            visEraAttempts = 0;
            visGiveUpEra = "";
            visState = "ok";
            shapeState = "ok";
            records.push("VIS_RESOLVED tick=" + tickCount + " value=" + foundValue
              + " matches=" + matches + " kids=" + kids.length + " at=" + foundIndex
              + " era=" + structureSeq + " visScans=" + scanLedger.vis + "/" + SCAN_VIS_MAX);
          } else {
            // Not a structure change: the era stays, so the attempt counter keeps
            // climbing towards VIS_RESOLVE_MAX instead of restarting.
            dropShape(false);
            visState = "unknown";
            visUnknownTicks++;
            records.push("VIS_UNRESOLVED tick=" + tickCount + " matches=" + matches
              + " kids=" + kids.length + " attempt=" + visEraAttempts + "/" + VIS_RESOLVE_MAX
              + " era=" + structureSeq + " visScans=" + scanLedger.vis + "/" + SCAN_VIS_MAX);
            if (visEraAttempts >= VIS_RESOLVE_MAX) {
              visGiveUpEra = era;
              records.push("VIS_UNKNOWN tick=" + tickCount + " attempts=" + visEraAttempts
                + " era=" + structureSeq
                + "; no child of the container reports contentVisibility."
                + " vis stays unknown for this structure");
            }
          }
        }
      }
    }

    let cIndex = -1;
    if (containerPtr) {
      for (let j = 0; j < siblings.length; j++) {
        if (samePtr(ptrAt(j), containerPtr)) { cIndex = j; break; }
      }
    }

    const order = orderName(fIdx);
    const contig = contiguous(fIdx);

    // Tri-state on purpose. UNKNOWN is neither healthy nor a violation, and it
    // breaks the streak so no violation can be counted across it.
    let belowC = null;
    if (cIndex >= 0) {
      let maxFlake = fIdx[0];
      for (let i = 1; i < fIdx.length; i++) if (fIdx[i] > maxFlake) maxFlake = fIdx[i];
      belowC = maxFlake < cIndex;
    }

    const folder = folderIn(parentText);
    const page = pageIn(parentText);

    // ---- transition classification (observation only) -----------------
    let transition = "none";
    if (!haveEpoch) {
      transition = "epoch-first";
    } else if (parentPtr !== lastParent) {
      transition = "parent";
    } else if (livePtrs.join(",") !== lastFlakePtrs) {
      transition = "rebuild";
    } else if (folder !== lastFolder) {
      transition = "folder";
    } else if (page !== lastPage) {
      transition = "page";
    } else if (vis !== lastVis) {
      transition = "visibility";
    } else if (order !== lastOrder) {
      transition = "order";
    } else if (nonFlake.join(",") !== lastNonFlake) {
      transition = "nonflake";
    }

    // A context change adopts a new baseline and goes quiet for a few ticks, so
    // the transition itself can never be counted as a violation. Page and
    // visibility changes are transitions too: the real defect happens during
    // one, and counting the first tick after a swipe would blame the swipe.
    if (transition === "epoch-first" || transition === "parent"
      || transition === "rebuild" || transition === "folder"
      || transition === "page" || transition === "visibility") {
      epochs++;
      epochOrder = order;
      haveEpoch = true;
      silentTicks = SILENCE_TICKS;
      violationStreak = 0;
      // A transition no longer re-arms the visibility scan. A new context can
      // bring a new container or a new structure, and both already start a new
      // era; anything else would let repeated swipes buy scans the ledger has
      // already spent.
      records.push("EPOCH#" + epochs + " transition=" + transition
        + " parent=" + parentPtr + " folder=" + folder
        + " baselineOrder=" + order);
      dumpSiblings(records, "epoch=" + epochs, siblings, fIdx, containerPtr, ptrAt);
    }

    let violated = false;
    let counted = false;
    let wasSilent = false;
    let unknown = false;

    if (silentTicks > 0) {
      // The transition tick itself and the two after it never count.
      wasSilent = true;
      silentTicks--;
    } else if (belowC === true) {
      violationStreak = 0;
      unknownTicks = 0;
    } else if (belowC === false) {
      violated = true;
      counted = true;
      violationStreak++;
      totalViolations++;
      unknownTicks = 0;
    } else {
      // Container unresolved. Not healthy, not a violation, and the streak ends
      // here so an unknown gap can never bridge two violation samples.
      unknown = true;
      unknownTicks++;
      unknownTotal++;
      violationStreak = 0;
      if (unknownTicks === 1) {
        records.push("CONTAINER_UNKNOWN tick=" + tickCount + " cIndex=" + cIndex
          + " container=" + (containerPtr || "?")
          + " streak reset; belowC is not treated as healthy");
      }
    }

    if (counted && violationStreak === 1) {
      records.push("VIOLATION_BEGIN streak=1 total=" + totalViolations
        + " container=" + (containerPtr || "?") + " cIndex=" + cIndex);
      dumpSiblings(records, "violation=" + totalViolations, siblings, fIdx, containerPtr, ptrAt);
    }

    const orderOK = haveEpoch ? (order === epochOrder) : true;

    lastParent = parentPtr;
    lastFolder = folder;
    lastPage = page;
    lastVis = vis;
    lastOrder = order;
    lastFlakePtrs = livePtrs.join(",");
    lastNonFlake = nonFlake.join(",");
    noHostTicks = 0;

    const lines = [];
    lines.push("tick=" + tickCount + "/" + MAX_TICKS + " gen=" + generation
      + " state=" + (wasSilent ? "SILENCE" : (unknown ? "UNKNOWN" : "OBSERVE"))
      + " silentLeft=" + silentTicks
      + " streak=" + violationStreak + " total=" + totalViolations
      + " unknownTicks=" + unknownTicks);
    lines.push("  parent=" + parentPtr + " class=" + classIn(parentText)
      + " folder=" + folder + " page=" + page + " vis=" + vis
      + " visState=" + visState + " shape=" + shapeState
      + " visAt=" + shapeIndex + " siblings=" + siblings.length);
    lines.push("  container=" + (containerPtr || "?") + " cIndex=" + cIndex
      + " flakes=" + liveFlakes.length + "/" + FLAKE_COUNT
      + " idx=[" + fIdx.join(",") + "] order=" + order
      + " orderOK=" + (orderOK ? 1 : 0) + " baseline=" + (epochOrder || "?"));
    lines.push("  nonFlake=[" + nonFlake.join(",") + "] len=" + nonFlake.length);
    lines.push("  flags belowC=" + (belowC === null ? "?" : (belowC ? 1 : 0))
      + " contig=" + (contig ? 1 : 0) + " violated=" + (violated ? 1 : 0)
      + " unknown=" + (unknown ? 1 : 0)
      + " transition=" + transition + " silenceAfter=" + silentTicks
      + " calls=" + callsThisTick + " desc=" + descThisTick
      + " chars=" + charsThisTick + " subviews=" + subviewsThisTick
      + " scans=cand" + scanLedger.candidate + "/" + SCAN_CANDIDATE_MAX
      + ",shape" + scanLedger.shape + "/" + SCAN_SHAPE_MAX
      + ",vis" + scanLedger.vis + "/" + SCAN_VIS_MAX);

    if (records.length) lines.push("  detail:\n" + records.join("\n"));

    return { detail: lines.join("\n") };
  }

  // ---- driver ---------------------------------------------------------
  function tick(myGen) {
    if (!active || myGen !== generation) return;
    tickCount++;

    callsThisTick = 0;
    descThisTick = 0;
    charsThisTick = 0;
    subviewsThisTick = 0;

    let result = null;
    let thrown = null;
    try {
      result = observe();
    } catch (e) {
      thrown = e;
    }

    callsTotal += callsThisTick;
    descTotal += descThisTick;
    charsTotal += charsThisTick;
    subviewsTotal += subviewsThisTick;
    if (callsThisTick > peakCalls) peakCalls = callsThisTick;

    if (thrown) {
      if (thrown.proto17Identity) {
        note17("FAILED identity-unavailable tick=" + tickCount + " gen=" + generation
          + " where=" + (thrown.proto17Where || "?")
          + " object=" + (thrown.proto17Object || "?")
          + " detail=" + String(thrown));
        stop("identity-unavailable");
        return;
      }
      if (thrown.proto17ScanKind) {
        note17("FAILED scan-kind tick=" + tickCount + " gen=" + generation
          + " where=" + (thrown.proto17Where || "?")
          + " object=" + (thrown.proto17Object || "?")
          + " detail=" + String(thrown));
        stop("scan-kind");
        return;
      }
      if (thrown.proto17Scan) {
        note17("FAILED scan-overrun tick=" + tickCount + " gen=" + generation
          + " where=" + (thrown.proto17Where || "?")
          + " detail=" + String(thrown));
        stop("scan-overrun");
        return;
      }
      if (thrown.proto17Budget) {
        note17("FAILED read-budget-exceeded tick=" + tickCount + " gen=" + generation
          + " calls=" + callsThisTick + " desc=" + descThisTick
          + " budget=" + CALL_BUDGET + " detail=" + String(thrown));
      } else {
        note17("FAILED read-error tick=" + tickCount + " gen=" + generation
          + " where=" + (thrown.proto17Where || "?") + " detail=" + String(thrown));
      }
      stop(thrown.proto17Budget ? "read-budget" : "read-error");
      return;
    }

    if (result.incomplete) {
      // A partially or wrongly built flake set cannot produce a hierarchy
      // sample. Stop instead of reporting a tick that looks normal.
      note17("FAILED flake-incomplete tick=" + tickCount + " gen=" + generation
        + " reason=" + result.reason + " detail=" + result.detail);
      stop("flake-incomplete");
      return;
    }

    if (result.inconsistent) {
      note17("FAILED identity-inconsistent tick=" + tickCount + " gen=" + generation
        + " reason=" + result.reason + " detail=" + result.detail);
      stop("identity-inconsistent");
      return;
    }

    if (result.absent) {
      noHostTicks++;
      if (noHostTicks === 1 || noHostTicks === NO_HOST_LIMIT) {
        note17("sample=" + tickCount + "/" + MAX_TICKS + " " + result.detail
          + " noHostTicks=" + noHostTicks + "/" + NO_HOST_LIMIT);
      }
      if (noHostTicks >= NO_HOST_LIMIT) {
        stop("no-host");
        return;
      }
      if (tickCount >= MAX_TICKS) stop("window-complete");
      return;
    }

    note17("p0 " + result.detail);

    if (tickCount >= MAX_TICKS) stop("window-complete");
  }

  function normalizeCancel(handle) {
    if (typeof handle === "function") return handle;
    if (handle && typeof handle.cancel === "function") {
      return function () { handle.cancel(); };
    }
    return null;
  }

  function start() {
    if (active) return;

    generation++;
    const myGen = generation;

    active = true;
    tickCount = 0;
    epochOrder = "";
    haveEpoch = false;
    lastParent = "";
    lastFolder = "";
    lastPage = "?";
    lastVis = "";
    lastOrder = "";
    lastFlakePtrs = "";
    lastNonFlake = "";
    violationStreak = 0;
    totalViolations = 0;
    silentTicks = 0;
    noHostTicks = 0;
    unknownTicks = 0;
    unknownTotal = 0;
    partialCount = 0;
    epochs = 0;
    selfTestState = 0;
    containerPtr = "";
    containerView = null;
    visKid = null;
    visResolved = false;
    visUnknownTicks = 0;
    structureSeq = 0;
    visEraAttempts = 0;
    visGiveUpEra = "";
    scanLedger.parent = 0;
    scanLedger.candidate = 0;
    scanLedger.shape = 0;
    scanLedger.vis = 0;
    candExhausted = false;
    shapeExhausted = false;
    visExhausted = false;
    shapeKids = [];
    shapePtrs = [];
    shapeIndex = -1;
    shapeCaptured = false;
    shapeBreaks = 0;
    unresolvedKey = "";
    callsThisTick = 0;
    descThisTick = 0;
    charsThisTick = 0;
    subviewsThisTick = 0;
    callsTotal = 0;
    descTotal = 0;
    charsTotal = 0;
    subviewsTotal = 0;
    peakCalls = 0;

    try {
      const handle = every(TICK_SECONDS, function () { tick(myGen); });
      const cancel = normalizeCancel(handle);

      if (cancel) {
        cancelHandles.push(cancel);
        note17("timer-started gen=" + myGen
          + " interval=" + TICK_SECONDS + "s maxTicks=" + MAX_TICKS
          + " handleKind=" + (typeof handle === "function" ? "function" : "object.cancel")
          + " callBudget=" + CALL_BUDGET
          + " pending=" + cancelHandles.length);
      } else {
        active = false;
        note17("timer-start-failed: unsupported cancel handle kind="
          + typeof handle + " gen=" + myGen);
      }
    } catch (e) {
      active = false;
      note17("timer-start-failed: " + String(e) + " gen=" + myGen);
    }
  }

  function stop(reason) {
    const wasActive = active;
    active = false;
    generation++; // any outstanding closure is dead from here on

    const pending = cancelHandles;
    cancelHandles = [];

    for (let i = 0; i < pending.length; i++) {
      try {
        pending[i]();
      } catch (e) {
        cancelHandles.push(pending[i]); // never drop a handle on failure
        note17("timer-cancel-error: " + String(e) + "; handle kept");
      }
    }

    note17("stop() reason=" + (reason || "manual") + " gen=" + generation
      + " wasActive=" + (wasActive ? 1 : 0)
      + " ticks=" + tickCount + " totalViolations=" + totalViolations
      + " streak=" + violationStreak + " epochs=" + epochs
      + " unknownTotal=" + unknownTotal + " partial=" + partialCount
      + " visUnknownTicks=" + visUnknownTicks
      + " scanParent=" + scanLedger.parent + "/" + MAX_TICKS
      + " scanCand=" + scanLedger.candidate + "/" + SCAN_CANDIDATE_MAX
      + " scanShape=" + scanLedger.shape + "/" + SCAN_SHAPE_MAX
      + " scanVis=" + scanLedger.vis + "/" + SCAN_VIS_MAX
      + " candExhausted=" + (candExhausted ? 1 : 0)
      + " shapeExhausted=" + (shapeExhausted ? 1 : 0)
      + " visExhausted=" + (visExhausted ? 1 : 0)
      + " shapeBreaks=" + shapeBreaks
      + " eras=" + structureSeq + " maxChildren=" + MAX_CHILDREN
      + " callBudget=" + CALL_BUDGET
      + " keptHandles=" + cancelHandles.length
      + " window=" + MAX_TICKS
      + " callsTotal=" + callsTotal + " descTotal=" + descTotal
      + " charsTotal=" + charsTotal + " subviewsTotal=" + subviewsTotal
      + " peakCalls=" + peakCalls);

    return { ticks: tickCount, totalViolations: totalViolations };
  }

  return { start: start, stop: stop };
})();
// ===== END PROTO17 P0 =====

function startPrototype() {
  running = true;
  startGlassDiagnostics();
  attachOrRefresh("start");
  // Probe 2 (read-only): start the sibling-order sampler once the host is attached.
  try { probe2.start(); } catch (e) {
    try { note("PROBE2 start isolated error: " + String(e)); } catch (_) {}
  }
  // Proto 17 P0 (read-only observation): start after the host is attached
  // and after Probe 2, so the first tick can see the six flakes.
  try { proto17.start(); } catch (e) {
    try { note("PROTO17 start isolated error: " + String(e)); } catch (_) {}
  }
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
  // Probe 2 (read-only): stop the sampler before any host cleanup runs.
  try { probe2.stop(); } catch (e) {
    try { note("PROBE2 stop isolated error: " + String(e)); } catch (_) {}
  }
  // Proto 17 P0: stop the observer before any host cleanup runs.
  try { proto17.stop("stop-prototype"); } catch (e) {
    try { note("PROTO17 stop isolated error: " + String(e)); } catch (_) {}
  }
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
