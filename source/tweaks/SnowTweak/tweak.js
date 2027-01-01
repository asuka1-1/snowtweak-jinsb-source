// SnowTweak — single-flake keyframe proof of concept for Jinsb.
// This branch deliberately creates ONE CALayer and ONE CAKeyframeAnimation.
// No CAEmitterLayer, JS per-frame loop, custom Objective-C subclass, or dylib.

const FLAKE_NAME = "com.snowtweak.jinsb.keyframe-prototype";
const FLAKE_SIZE = 16;
let flakeLayer = null;
let flakeReady = false;
let attachedHostLayer = null;
let attachedWindow = null;
let attachedBoundsSignature = "";
let windowWatcher = null;
let running = true;
let loggedStart = false;

function note(message) {
  try { log("[SnowTweak][KeyframeProto] " + message); } catch (_) {}
}

function findSpringBoardWindow() {
  const windows = views("UIWindow");
  let fallback = null;
  let selected = null;
  let lowestLevel = Infinity;

  for (const window of windows) {
    try {
      if (window.isHidden()) continue;
      const b = window.bounds();
      if (!b || b.length < 4 || !(b[2] > 0) || !(b[3] > 0)) continue;
      if (!fallback) fallback = window;
      const level = Number(window.windowLevel());
      if (Number.isFinite(level) && level < lowestLevel) {
        selected = window;
        lowestLevel = level;
      }
    } catch (_) {}
  }
  return selected || fallback;
}

function removeFlake() {
  const layer = flakeLayer;
  if (!layer) return;

  // Keep the reference until detachment succeeds, so a later watcher/stop
  // can retry cleanup if a remote call temporarily fails.
  try { layer.removeAllAnimations(); }
  catch (error) { note("remove animations safely: " + String(error)); }

  try {
    layer.removeFromSuperlayer();
    flakeLayer = null;
    flakeReady = false;
  } catch (error) {
    note("detach flake safely; will retry: " + String(error));
  }
}

function makeFlake(hostLayer, hostBounds) {
  let layer = null;
  try {
    const image = cls("UIImage").systemImageNamed_("snowflake");
    if (!image) {
      note("SF Symbol snowflake unavailable; no layer attached");
      return false;
    }

    const tinted = image.imageWithTintColor_(cls("UIColor").whiteColor());
    const cgImage = tinted ? tinted.CGImage() : null;
    if (!cgImage) {
      note("could not obtain CGImage; no layer attached");
      return false;
    }

    const left = Number(hostBounds[0]) || 0;
    const top = Number(hostBounds[1]) || 0;
    const width = Number(hostBounds[2]);
    const height = Number(hostBounds[3]);
    if (!(width > 0) || !(height > 0)) return false;

    // One controlled path in the host layer's own coordinate space:
    // top centre -> mid-screen with a tiny horizontal drift -> bottom.
    const x0 = left + width * 0.50;
    const x1 = x0 + 10;
    const y0 = top - FLAKE_SIZE;
    const y1 = top + height * 0.50;
    const y2 = top + height + FLAKE_SIZE;

    layer = cls("CALayer").layer();
    if (!layer) {
      note("CALayer unavailable");
      return false;
    }

    // Track the layer immediately. Any later bridge exception can now be
    // cleaned up by this function, the watcher, or the switch-off path.
    flakeLayer = layer;
    flakeReady = false;
    layer.setName_(FLAKE_NAME);
    layer.setContents_(cgImage);
    layer.setContentsScale_(Number(device.scale) || 3);
    layer.setContentsGravity_("resizeAspect");
    layer.setBounds_([0, 0, FLAKE_SIZE, FLAKE_SIZE]);
    layer.setPosition_([x0, y0]);
    layer.setOpacity_(0.92);
    layer.setZPosition_(10000);
    layer.setMasksToBounds_(false);
    hostLayer.addSublayer_(layer);

    // Jinsb converts numeric arrays to CGPoint structs. NSValue packages
    // those points for CAKeyframeAnimation's NSArray-valued "values".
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

    // If Jinsb exits unexpectedly, SpringBoard hides this test layer.
    whenGone(layer, "setHidden:", 1);

    note("one flake attached; hostBounds=" + String(hostBounds)
      + " path=(" + x0 + "," + y0 + ")->(" + x1 + "," + y1
      + ")->(" + x1 + "," + y2 + ") duration=10s");
    return true;
  } catch (error) {
    note("flake creation failed; cleaning up: " + String(error));
    if (layer) removeFlake();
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

    const host = window.layer();
    const bounds = host.bounds();
    if (!bounds || bounds.length < 4) return;
    const signature = String(bounds);
    const sameHost = attachedHostLayer && !!host.isEqual_(attachedHostLayer);
    if (sameHost && signature === attachedBoundsSignature && flakeLayer && flakeReady) return;

    removeFlake();
    if (flakeLayer) {
      note("previous layer still attached; postponing replacement until cleanup succeeds");
      return;
    }
    attachedHostLayer = host;
    attachedWindow = window;
    attachedBoundsSignature = signature;
    makeFlake(host, bounds);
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
  attachedHostLayer = null;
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
