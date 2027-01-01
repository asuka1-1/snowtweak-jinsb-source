// SnowTweak — single-flake keyframe proof of concept for Jinsb.
// This branch deliberately creates ONE CALayer and ONE CAKeyframeAnimation.
// No CAEmitterLayer, JS per-frame loop, custom Objective-C subclass, or dylib.

const FLAKE_NAME = "com.snowtweak.jinsb.keyframe-prototype";
const FLAKE_SIZE = 16;
let flakeView = null;
let flakeAnimationLayer = null;
let flakeReady = false;
let attachedHostView = null;
let attachedBoundsSignature = "";
let windowWatcher = null;
let running = true;
let loggedStart = false;
let loggedWindowInventory = false;
let loggedNoEligibleWindow = false;

function note(message) {
  try { log("[SnowTweak][KeyframeProto] " + message); } catch (_) {}
}

function findHomeScreenHost() {
  const roots = views("SBRootFolderView");
  let selected = null;
  let selectedBounds = null;
  let selectedInsertIndex = -1;
  let inventory = [];

  // Jinsb's bundled Atria source identifies SBRootFolderView as the iOS 17+
  // Home Screen icon container, including the path checked on iOS 27.2.
  for (const root of roots) {
    try {
      if (root.isHidden() || Number(root.alpha()) < 0.01) continue;
      const bounds = root.bounds();
      const window = root.window();
      if (!window || window.isHidden() || !window.isKeyWindow()) continue;
      if (!bounds || bounds.length < 4 || !(bounds[2] > 0) || !(bounds[3] > 0)) continue;

      const iconLists = root.iconListViews();
      const dock = root.dockView();
      const subviews = root.subviews();
      if (!iconLists || iconLists.length === 0 || !subviews) {
        inventory.push("root candidate lacks iconListViews/subviews");
        continue;
      }

      // Insert before the earliest icon page or dock child. This preserves
      // earlier background siblings while keeping snow behind icons and dock.
      let insertIndex = subviews.length;
      let matched = 0;
      const protectedViews = [];
      for (const iconList of iconLists) protectedViews.push(iconList);
      if (dock) protectedViews.push(dock);

      for (const protectedView of protectedViews) {
        for (let i = 0; i < subviews.length; i++) {
          if (subviews[i].isEqual_(protectedView)) {
            if (i < insertIndex) insertIndex = i;
            matched++;
            break;
          }
        }
      }
      if (matched === 0 || insertIndex >= subviews.length) {
        inventory.push("root candidate could not locate icon/dock children in subviews");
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
      break;
    } catch (error) {
      inventory.push("root candidate error=" + String(error));
    }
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
  return selected ? { view: selected, bounds: selectedBounds, insertIndex: selectedInsertIndex } : null;
}

function removeFlake() {
  const view = flakeView;
  if (!view) return;

  try {
    const layer = flakeAnimationLayer || view.layer();
    if (layer) layer.removeAllAnimations();
  } catch (error) {
    note("remove animations safely: " + String(error));
  }

  try {
    view.removeFromSuperview();
    flakeView = null;
    flakeAnimationLayer = null;
    flakeReady = false;
  } catch (error) {
    note("detach flake view safely; will retry: " + String(error));
  }
}

function makeFlake(hostView, hostBounds, insertIndex) {
  let view = null;
  try {
    const image = cls("UIImage").systemImageNamed_("snowflake");
    if (!image) {
      note("SF Symbol snowflake unavailable; no view attached");
      return false;
    }

    const tinted = image.imageWithTintColor_(cls("UIColor").whiteColor());
    if (!tinted) {
      note("could not create tinted snowflake image; no view attached");
      return false;
    }

    const left = Number(hostBounds[0]) || 0;
    const top = Number(hostBounds[1]) || 0;
    const width = Number(hostBounds[2]);
    const height = Number(hostBounds[3]);
    if (!(width > 0) || !(height > 0)) return false;

    // SBRootFolderView subviews use the root view's point coordinate space.
    const x0 = left + width * 0.50;
    const x1 = x0 + 10;
    const y0 = top - FLAKE_SIZE;
    const y1 = top + height * 0.50;
    const y2 = top + height + FLAKE_SIZE;

    // UIImageView accepts UIImage directly. This avoids passing CGImageRef
    // through the JS bridge's raw-pointer conversion as an Objective-C object.
    view = cls("UIImageView").alloc().initWithImage_(tinted);
    if (!view) {
      note("UIImageView creation failed");
      return false;
    }

    flakeView = view;
    flakeReady = false;
    view.setBounds_([0, 0, FLAKE_SIZE, FLAKE_SIZE]);
    view.setCenter_([x0, y0]);
    view.setContentMode_(1); // UIViewContentModeScaleAspectFit
    view.setUserInteractionEnabled_(false);
    view.setOpaque_(false);
    view.setBackgroundColor_(cls("UIColor").clearColor());
    view.setAlpha_(0.92);
    // Keep snow behind icon pages and dock; elevated zPosition would defeat
    // the UIKit subview order, so leave the backing layer at its default z=0.
    hostView.insertSubview_atIndex_(view, insertIndex);

    const layer = view.layer();
    if (!layer) {
      note("UIImageView backing layer unavailable");
      removeFlake();
      return false;
    }
    flakeAnimationLayer = layer;
    layer.setName_(FLAKE_NAME);
    layer.setMasksToBounds_(false);

    // CGPoint values are copied across the bridge as NSValue instances.
    const point = cls("NSValue").valueWithCGPoint_;
    const animation = cls("CAKeyframeAnimation").animationWithKeyPath_("position");
    if (!point || !animation) {
      note("CGPoint NSValue or CAKeyframeAnimation unavailable");
      removeFlake();
      return false;
    }

    animation.setValues_([
      point([x0, y0]),
      point([x1, y1]),
      point([x1, y2])
    ]);
    animation.setKeyTimes_([0, 0.5, 1]);
    animation.setCalculationMode_("linear");
    animation.setDuration_(10.0);
    animation.setRepeatCount_(0.0);
    animation.setRemovedOnCompletion_(false);
    animation.setFillMode_("forwards");
    layer.addAnimation_forKey_(animation, "snow-fall-once");
    flakeReady = true;

    whenGone(view, "setHidden:", 1);

    note("one flake UIImageView attached; bounds=" + String(hostBounds)
      + " path=(" + x0 + "," + y0 + ")->(" + x1 + "," + y1
      + ")->(" + x1 + "," + y2 + ") duration=10s");
    return true;
  } catch (error) {
    note("flake creation failed; cleaning up: " + String(error));
    if (view) removeFlake();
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
    if (sameHost && signature === attachedBoundsSignature && flakeView && flakeReady) return;

    removeFlake();
    if (flakeView) {
      note("previous layer still attached; postponing replacement until cleanup succeeds");
      return;
    }
    attachedHostView = rootView;
    attachedBoundsSignature = signature;
    makeFlake(rootView, bounds, host.insertIndex);
    loggedStart = true;
  } catch (error) {
    note("attach failed safely: " + String(error));
  }
}

function startPrototype() {
  running = true;
  attachOrRefresh("start");
  if (!windowWatcher) windowWatcher = every(2, () => attachOrRefresh("watcher"));
}

function stopPrototype() {
  running = false;
  if (windowWatcher) {
    windowWatcher();
    windowWatcher = null;
  }
  flakeReady = false;
  removeFlake();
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
