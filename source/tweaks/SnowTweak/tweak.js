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

function startPrototype() {
  running = true;
  startGlassDiagnostics();
  attachOrRefresh("start");
  // Probe 2 (read-only): start the sibling-order sampler once the host is attached.
  try { probe2.start(); } catch (e) {
    try { note("PROBE2 start isolated error: " + String(e)); } catch (_) {}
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
