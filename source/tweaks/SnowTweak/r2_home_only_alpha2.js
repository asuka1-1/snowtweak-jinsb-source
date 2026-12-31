// SnowTweak R2 alpha.2 — SpringBoard home-screen-only particle prototype.
// Attach to SBRootFolderView, never to a generic UIWindow.
// Each particle has a multi-cycle randomized Core Animation track. JS only samples diagnostics.

const R2P_COUNT = 60;
const R2P_CYCLES = 6;
let r2pContainer = null;
let r2pLayers = [];
let r2pSampler = null;

function r2pLog(message) {
  try { log("[SnowTweak][R2P2] " + message); } catch (_) {}
}

function r2pRandom(seed) {
  let state = (seed >>> 0) || 0x51A7E;
  return function () {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function r2pBetween(random, min, max) {
  return min + (max - min) * random();
}

function r2pStop() {
  try {
    if (r2pSampler) {
      r2pSampler();
      r2pSampler = null;
    }
  } catch (_) {}
  try {
    if (r2pContainer) r2pContainer.removeFromSuperlayer();
  } catch (error) {
    r2pLog("cleanup warning: " + String(error));
  }
  r2pContainer = null;
  r2pLayers = [];
  r2pLog("stopped; home-screen container detached");
}

function r2pFindHomeRoot() {
  let candidates = [];
  try { candidates = views("SBRootFolderView") || []; }
  catch (error) {
    r2pLog("home-root query failed: " + String(error));
    return null;
  }

  for (const candidate of candidates) {
    try {
      const window = candidate.window();
      const bounds = candidate.bounds();
      if (!window || candidate.isHidden() || Number(candidate.alpha()) <= 0.01) continue;
      if (!bounds || bounds.length < 4 || !(bounds[2] > 0) || !(bounds[3] > 0)) continue;
      return candidate;
    } catch (_) {}
  }
  return null;
}

function r2pMakeParticle(container, index, width, height, image, scale, random, NSValueClass) {
  const size = r2pBetween(random, 10, 22);
  const alpha = r2pBetween(random, 0.48, 0.90);
  const values = [];
  const keyTimes = [];
  const opacityValues = [];
  let elapsed = 0;
  let x = r2pBetween(random, size, Math.max(size + 1, width - size));
  const initialY = -size - r2pBetween(random, 0, height * 0.72);

  // Start particles at randomized vertical phases, then precompute six distinct respawn tracks.
  const totalTimeline = [];
  for (let cycle = 0; cycle < R2P_CYCLES; cycle++) {
    const speed = r2pBetween(random, 34, 76);
    const startY = cycle === 0 ? initialY : -size;
    const travelDistance = height + size - startY;
    const duration = travelDistance / speed;
    const drift = r2pBetween(random, -34, 34);
    const sway = r2pBetween(random, 7, 24);
    const swayPhase = r2pBetween(random, 0, Math.PI * 2);
    const nextX = r2pBetween(random, size, Math.max(size + 1, width - size));
    const rotation = r2pBetween(random, -Math.PI * 2, Math.PI * 2);

    const topX = x;
    const midX = topX + drift * 0.5 + Math.sin(swayPhase + Math.PI) * sway;
    const bottomX = topX + drift + Math.sin(swayPhase + Math.PI * 2) * sway;

    totalTimeline.push({
      start: elapsed,
      visible: elapsed + 0.35,
      bottom: elapsed + duration,
      fade: elapsed + duration + 0.12,
      topX, midX, bottomX, nextX,
      duration, rotation
    });
    elapsed += duration + 0.48;
    x = nextX;
  }

  const totalDuration = elapsed;
  function addPoint(time, px, py, opacity) {
    keyTimes.push(Math.max(0, Math.min(1, time / totalDuration)));
    values.push(NSValueClass.valueWithCGPoint_([px, py]));
    opacityValues.push(opacity);
  }

  for (const track of totalTimeline) {
    const sizeOffset = size;
    addPoint(track.start, track.topX, -sizeOffset, 0);
    addPoint(track.visible, track.topX, -sizeOffset, alpha);
    addPoint(track.start + track.duration * 0.52,
      track.midX, height * 0.52, alpha);
    addPoint(track.bottom, track.bottomX, height + sizeOffset, alpha);
    addPoint(track.fade, track.bottomX, height + sizeOffset, 0);
  }
  const finalTrack = totalTimeline[totalTimeline.length - 1];
  addPoint(totalDuration, finalTrack.nextX, -size, 0);

  const layer = cls("CALayer").layer();
  if (!layer) throw new Error("CALayer unavailable for particle " + index);
  layer.setName_("com.snowtweak.r2p2.particle." + index);
  layer.setBounds_([0, 0, size, size]);
  layer.setPosition_([totalTimeline[0].topX, totalTimeline[0].startY]);
  layer.setContents_(image);
  layer.setContentsScale_(scale);
  layer.setOpacity_(0);
  layer.setZPosition_(r2pBetween(random, 1, 30));
  container.addSublayer_(layer);

  const move = cls("CAKeyframeAnimation").animationWithKeyPath_("position");
  move.setValues_(values);
  move.setKeyTimes_(keyTimes);
  move.setCalculationMode_("linear");
  move.setDuration_(totalDuration);
  move.setRepeatCount_(1000000);
  move.setRemovedOnCompletion_(false);
  move.setFillMode_("both");
  layer.addAnimation_forKey_(move, "r2p2.position");

  const fade = cls("CAKeyframeAnimation").animationWithKeyPath_("opacity");
  fade.setValues_(opacityValues);
  fade.setKeyTimes_(keyTimes);
  fade.setCalculationMode_("linear");
  fade.setDuration_(totalDuration);
  fade.setRepeatCount_(1000000);
  fade.setRemovedOnCompletion_(false);
  fade.setFillMode_("both");
  layer.addAnimation_forKey_(fade, "r2p2.opacity");

  const rotate = cls("CABasicAnimation").animationWithKeyPath_("transform.rotation.z");
  rotate.setFromValue_(0);
  rotate.setToValue_(totalTimeline.reduce((sum, track) => sum + track.rotation, 0));
  rotate.setDuration_(totalDuration);
  rotate.setRepeatCount_(1000000);
  rotate.setRemovedOnCompletion_(false);
  rotate.setFillMode_("both");
  layer.addAnimation_forKey_(rotate, "r2p2.rotation");

  if (index < 3) {
    r2pLog("p" + index
      + " size=" + size.toFixed(1)
      + " x0=" + totalTimeline[0].topX.toFixed(1)
      + " duration=" + totalDuration.toFixed(2)
      + " cycles=" + R2P_CYCLES
      + " drift0=" + (totalTimeline[0].bottomX - totalTimeline[0].topX).toFixed(1)
      + " rotationTotal=" + totalTimeline.reduce((sum, track) => sum + track.rotation, 0).toFixed(2));
  }
  r2pLayers.push(layer);
}

function r2pStart() {
  try {
    if (r2pContainer) r2pStop();

    const homeRoot = r2pFindHomeRoot();
    if (!homeRoot) {
      r2pLog("WAIT: no visible SBRootFolderView; no overlay attached");
      return;
    }

    const bounds = homeRoot.bounds();
    const width = Number(bounds[2]);
    const height = Number(bounds[3]);
    if (!(width > 0 && height > 0)) throw new Error("invalid home-root bounds " + String(bounds));

    const symbol = cls("UIImage").systemImageNamed_("snowflake");
    const tinted = symbol ? symbol.imageWithTintColor_(cls("UIColor").whiteColor()) : null;
    const image = tinted ? tinted.CGImage() : null;
    if (!image) throw new Error("SF Symbol snowflake image unavailable");

    const hostLayer = homeRoot.layer();
    const container = cls("CALayer").layer();
    if (!container) throw new Error("container CALayer unavailable");
    r2pContainer = container;
    container.setName_("com.snowtweak.r2p2.home-container");
    container.setFrame_(bounds);
    container.setMasksToBounds_(false);
    container.setZPosition_(10000);
    hostLayer.addSublayer_(container);
    whenGone(container, "setHidden:", 1);

    const random = r2pRandom(0xA11CE);
    const NSValueClass = cls("NSValue");
    const scale = Number(device.scale) || 3;
    for (let i = 0; i < R2P_COUNT; i++) {
      r2pMakeParticle(container, i, width, height, image, scale, random, NSValueClass);
    }

    r2pLog("PASS: built " + R2P_COUNT + " home-root particles; " + R2P_CYCLES + " randomized respawn cycles each");
    r2pLog("homeRoot=" + String(homeRoot)
      + " rootBounds=" + String(bounds)
      + " parent=" + String(container.superlayer())
      + " containerZ=" + String(container.zPosition())
      + " sublayers=" + String(r2pLayers.length));

    const sampleLayer = r2pLayers[0];
    r2pSampler = every(5, () => {
      try {
        const presentation = sampleLayer.presentationLayer();
        const position = presentation ? presentation.position() : "nil";
        r2pLog("tick p0.presentationPosition=" + String(position)
          + " live=" + String(container.sublayers().length));
      } catch (error) {
        r2pLog("tick unavailable: " + String(error));
      }
    });
  } catch (error) {
    r2pLog("FAIL: " + String(error));
    r2pStop();
  }
}

r2pLog("script evaluated; starting home-screen-only R2 alpha.2");
r2pStart();
onSwitch(on => {
  if (on) r2pStart();
  else r2pStop();
});
