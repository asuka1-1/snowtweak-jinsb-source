// SnowTweak for Jinsb — experimental SpringBoard-only prototype.
// Rendering is delegated to Core Animation's CAEmitterLayer; JavaScript does not
// move individual particles on a timer. The CALayer is non-interactive.

let snowEmitter = null;
let attachedWindow = null;
let windowWatcher = null;
let running = true;
let snowflakeImage = null;
let loggedNoWindow = false;
let loggedGeometry = false;

function setting(key, fallback) {
  const value = Number(pref(key));
  return Number.isFinite(value) ? value : fallback;
}

function findSpringBoardWindow() {
  const windows = views("UIWindow");
  let fallback = null;
  let selected = null;
  let lowestLevel = Infinity;

  for (const window of windows) {
    try {
      if (window.isHidden()) continue;
      const bounds = window.bounds();
      if (!bounds || bounds.length < 4 || !(bounds[2] > 0) || !(bounds[3] > 0)) continue;
      if (!fallback) fallback = window;

      // Prefer the ordinary app-level window over status-bar/alert windows.
      const level = Number(window.windowLevel());
      if (Number.isFinite(level) && level < lowestLevel) {
        selected = window;
        lowestLevel = level;
      }
    } catch (_) {
      // Keep the first visible, non-empty window as a conservative fallback.
    }
  }
  return selected || fallback;
}

function makeSnowCell(scale, velocity, rateFactor) {
  const cell = cls("CAEmitterCell").emitterCell();
  cell.setContents_(snowflakeImage);
  cell.setBirthRate_(setting("density", 4) * rateFactor);
  cell.setLifetime_(14);
  cell.setLifetimeRange_(3);
  cell.setVelocity_(velocity);
  cell.setVelocityRange_(velocity * 0.45);
  cell.setEmissionLongitude_(Math.PI / 2);
  cell.setEmissionRange_(0.04);
  cell.setYAcceleration_(8);
  cell.setScale_(scale);
  cell.setScaleRange_(scale * 0.45);
  cell.setAlphaRange_(0.25);
  cell.setSpinRange_(0.8);
  return cell;
}

function configureEmitter() {
  if (!snowEmitter || !snowflakeImage) return;
  const cells = [
    makeSnowCell(0.18, 28, 0.30),
    makeSnowCell(0.25, 42, 0.45),
    makeSnowCell(0.34, 56, 0.25)
  ];
  snowEmitter.setEmitterCells_(cells);
  snowEmitter.setSpeed_(setting("speed", 1));
  snowEmitter.setOpacity_(setting("opacity", 0.85));
}

function createEmitter() {
  const image = cls("UIImage").systemImageNamed_("snowflake");
  if (!image) {
    log("[SnowTweak] SF Symbol 'snowflake' is unavailable; refusing to attach an empty overlay.");
    return false;
  }

  const tintedImage = image.imageWithTintColor_(cls("UIColor").whiteColor());
  const cgImage = tintedImage ? tintedImage.CGImage() : null;
  if (!cgImage) {
    log("[SnowTweak] Could not obtain the snowflake image; refusing to attach.");
    return false;
  }

  snowflakeImage = cgImage;
  snowEmitter = cls("CAEmitterLayer").layer();
  if (!snowEmitter) {
    log("[SnowTweak] CAEmitterLayer is unavailable.");
    return false;
  }

  snowEmitter.setName_("com.snowtweak.jinsb.snow");
  snowEmitter.setEmitterShape_("line");
  snowEmitter.setEmitterMode_("surface");
  snowEmitter.setRenderMode_("unordered");
  snowEmitter.setZPosition_(10000);
  snowEmitter.setContentsScale_(Number(device.scale) || 3);
  configureEmitter();

  // If Jinsb exits unexpectedly, SpringBoard hides the emitter itself.
  whenGone(snowEmitter, "setHidden:", 1);
  return true;
}


function readLayerValue(layer, selector) {
  try {
    const value = layer[selector]();
    try { return String(value); } catch (_) { return "<value not stringifiable>"; }
  } catch (error) {
    return "unavailable: " + String(error);
  }
}

function logGeometrySnapshot(window, hostLayer, bounds) {
  // Emit plain strings one at a time. Avoid JSON.stringify on Objective-C bridge proxies.
  log("[SnowTweak][Geometry] windowBounds=" + String(bounds));
  log("[SnowTweak][Geometry] windowFrame=" + readLayerValue(window, "frame"));
  log("[SnowTweak][Geometry] hostFrame=" + readLayerValue(hostLayer, "frame"));
  log("[SnowTweak][Geometry] hostBounds=" + readLayerValue(hostLayer, "bounds"));
  log("[SnowTweak][Geometry] hostPosition=" + readLayerValue(hostLayer, "position"));
  log("[SnowTweak][Geometry] hostAnchorPoint=" + readLayerValue(hostLayer, "anchorPoint"));
  log("[SnowTweak][Geometry] hostGeometryFlipped=" + readLayerValue(hostLayer, "isGeometryFlipped"));
  log("[SnowTweak][Geometry] hostTransform=" + readLayerValue(hostLayer, "transform"));
  log("[SnowTweak][Geometry] hostSublayerTransform=" + readLayerValue(hostLayer, "sublayerTransform"));
  log("[SnowTweak][Geometry] emitterFrame=" + readLayerValue(snowEmitter, "frame"));
  log("[SnowTweak][Geometry] emitterBounds=" + readLayerValue(snowEmitter, "bounds"));
  log("[SnowTweak][Geometry] emitterPosition=" + readLayerValue(snowEmitter, "position"));
  log("[SnowTweak][Geometry] emitterAnchorPoint=" + readLayerValue(snowEmitter, "anchorPoint"));
  log("[SnowTweak][Geometry] emitterGeometryFlipped=" + readLayerValue(snowEmitter, "isGeometryFlipped"));
  log("[SnowTweak][Geometry] emitterTransform=" + readLayerValue(snowEmitter, "transform"));
  log("[SnowTweak][Geometry] emitterSublayerTransform=" + readLayerValue(snowEmitter, "sublayerTransform"));
  log("[SnowTweak][Geometry] emitterPositionSetting=" + readLayerValue(snowEmitter, "emitterPosition"));
  log("[SnowTweak][Geometry] emitterSizeSetting=" + readLayerValue(snowEmitter, "emitterSize"));
}

function attachOrResize() {
  if (!running) return;
  try {
    const window = findSpringBoardWindow();
    if (!window) {
      if (!loggedNoWindow) {
        log("[SnowTweak] No SpringBoard UIWindow is currently available; will retry.");
        loggedNoWindow = true;
      }
      return;
    }

    const bounds = window.bounds();
    if (!bounds || bounds.length < 4 || !(bounds[2] > 0) || !(bounds[3] > 0)) return;

    if (!snowEmitter && !createEmitter()) return;

    const hostLayer = window.layer();
    if (attachedWindow !== window) {
      if (attachedWindow) snowEmitter.removeFromSuperlayer();
      hostLayer.addSublayer_(snowEmitter);
      attachedWindow = window;
    }

    snowEmitter.setFrame_(bounds);
    snowEmitter.setEmitterPosition_([bounds[2] / 2, 0]);
    snowEmitter.setEmitterSize_([bounds[2], 1]);
    if (!loggedGeometry) {
      logGeometrySnapshot(window, hostLayer, bounds);
      loggedGeometry = true;
    }
    loggedNoWindow = false;
  } catch (error) {
    log("[SnowTweak] Attach/resize failed safely:", String(error));
  }
}

function startSnow() {
  running = true;
  attachOrResize();
  if (!windowWatcher) windowWatcher = every(2, attachOrResize);
}

function stopSnow() {
  running = false;
  if (windowWatcher) {
    windowWatcher();
    windowWatcher = null;
  }
  if (snowEmitter) snowEmitter.removeFromSuperlayer();
  attachedWindow = null;
}

startSnow();
onPrefs(() => configureEmitter());
onSwitch(on => {
  if (on) startSnow();
  else stopSnow();
});
