// SnowTweak — single-flake keyframe proof of concept for Jinsb.
// This branch deliberately creates ONE CALayer and ONE CAKeyframeAnimation.
// No CAEmitterLayer, JS per-frame loop, custom Objective-C subclass, or dylib.

const FLAKE_NAME = "com.snowtweak.jinsb.keyframe-prototype";
const FLAKE_SIZE = 16;
let flakeView = null;
let flakeAnimationLayer = null;
let flakeReady = false;
let attachedWindow = null;
let attachedBoundsSignature = "";
let windowWatcher = null;
let running = true;
let loggedStart = false;
let loggedWindowInventory = false;
let loggedNoEligibleWindow = false;

function note(message) {
  try { log("[SnowTweak][KeyframeProto] " + message); } catch (_) {}
}

function findSpringBoardWindow() {
  const windows = views("UIWindow");
  let selected = null;
  let selectedLevel = Infinity;

  // Do not infer the Home Screen host from windowLevel alone. SpringBoard
  // exposes many visible internal windows; only consider its active key
  // window with a root controller. If that cannot be established, fail closed.
  let inventory = [];
  for (const window of windows) {
    try {
      if (window.isHidden()) continue;
      const b = window.bounds();
      if (!b || b.length < 4 || !(b[2] > 0) || !(b[3] > 0)) continue;

      const key = !!window.isKeyWindow();
      const root = window.rootViewController();
      const hasRoot = !!root;
      const level = Number(window.windowLevel());
      inventory.push("key=" + key + ",root=" + hasRoot
        + ",level=" + level + ",bounds=" + String(b));

      if (!key || !hasRoot) continue;
      if (Number.isFinite(level) && level < selectedLevel) {
        selected = window;
        selectedLevel = level;
      }
    } catch (error) {
      inventory.push("candidate-read-error=" + String(error));
    }
  }

  if (!loggedWindowInventory && windows.length > 0) {
    note("window candidates=" + windows.length + " " + inventory.join(" || "));
    loggedWindowInventory = true;
  }
  if (!selected) {
    if (!loggedNoEligibleWindow && windows.length > 0) {
      note("no eligible key window with rootViewController; refusing unsafe fallback");
      loggedNoEligibleWindow = true;
    }
  } else {
    loggedNoEligibleWindow = false;
    note("selected key window with rootViewController; level=" + selectedLevel);
  }
  return selected;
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

function makeFlake(window, hostBounds) {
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

    // UIWindow subviews use the window's point coordinate space.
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
    window.addSubview_(view);

    const layer = view.layer();
    if (!layer) {
      note("UIImageView backing layer unavailable");
      removeFlake();
      return false;
    }
    flakeAnimationLayer = layer;
    layer.setName_(FLAKE_NAME);
    layer.setZPosition_(10000);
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
    const window = findSpringBoardWindow();
    if (!window) {
      if (!loggedStart) note("no visible non-empty SpringBoard window yet");
      loggedStart = true;
      return;
    }

    const bounds = window.bounds();
    if (!bounds || bounds.length < 4) return;
    const signature = String(bounds);
    const sameHost = attachedWindow && !!window.isEqual_(attachedWindow);
    if (sameHost && signature === attachedBoundsSignature && flakeView && flakeReady) return;

    removeFlake();
    if (flakeView) {
      note("previous layer still attached; postponing replacement until cleanup succeeds");
      return;
    }
    attachedWindow = window;
    attachedBoundsSignature = signature;
    makeFlake(window, bounds);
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
  attachedWindow = null;
  attachedBoundsSignature = "";
  note("stopped; prototype layer removed");
}

note("script evaluated");
startPrototype();
onSwitch(on => {
  if (on) startPrototype();
  else stopPrototype();
});
