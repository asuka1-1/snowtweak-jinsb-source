// SnowTweak R2 — 12-particle keyframe prototype for Jinsb.
// Isolated test package. Each flake is a CALayer animated by Core Animation;
// JavaScript only builds the tracks once and does not run a frame timer.

let r2pContainer = null;
let r2pLayers = [];

function r2pLog(message) {
  try { log("[SnowTweak][R2P] " + message); } catch (_) {}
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
    if (r2pContainer) r2pContainer.removeFromSuperlayer();
  } catch (error) {
    r2pLog("cleanup warning: " + String(error));
  }
  r2pContainer = null;
  r2pLayers = [];
  r2pLog("stopped; container detached");
}

function r2pFindWindow() {
  const windows = views("UIWindow");
  let fallback = null;
  for (const candidate of windows || []) {
    try {
      const b = candidate.bounds();
      if (candidate.isHidden() || !b || b.length < 4 || !(b[2] > 0) || !(b[3] > 0)) continue;
      if (!fallback) fallback = candidate;
      if (Number(candidate.windowLevel()) === 0) return candidate;
    } catch (_) {}
  }
  return fallback;
}

function r2pMakeParticle(container, index, width, height, image, scale, random, NSValueClass) {
  const size = r2pBetween(random, 13, 25);
  const x0 = r2pBetween(random, size, Math.max(size + 1, width - size));
  const y0 = -size - r2pBetween(random, 0, height * 0.65);
  const speed = r2pBetween(random, 24, 58);
  const distance = height + size - y0;
  const duration = distance / speed;
  const drift = r2pBetween(random, -18, 18);
  const sway = r2pBetween(random, 9, 28);
  const swayPhase = r2pBetween(random, 0, Math.PI * 2);
  const phaseOffset = random() * duration;
  const spinRate = r2pBetween(random, 0.18, 1.05) * (random() < 0.5 ? -1 : 1);
  const depth = r2pBetween(random, 0.35, 1.0);
  const alpha = r2pBetween(random, 0.42, 0.92);

  const values = [];
  const keyTimes = [0, 1/6, 2/6, 3/6, 4/6, 5/6, 1];
  for (let k = 0; k < keyTimes.length; k++) {
    const t = keyTimes[k];
    const x = x0 + drift * t + Math.sin(swayPhase + t * Math.PI * 2) * sway;
    const y = y0 + distance * t;
    values.push(NSValueClass.valueWithCGPoint_([x, y]));
  }

  const layer = cls("CALayer").layer();
  if (!layer) throw new Error("CALayer unavailable for particle " + index);
  layer.setName_("com.snowtweak.r2.particle." + index);
  layer.setBounds_([0, 0, size, size]);
  layer.setPosition_([x0, y0]);
  layer.setContents_(image);
  layer.setContentsScale_(scale);
  layer.setOpacity_(alpha);
  layer.setZPosition_(depth * 30);
  container.addSublayer_(layer);

  const move = cls("CAKeyframeAnimation").animationWithKeyPath_("position");
  move.setValues_(values);
  move.setKeyTimes_(keyTimes);
  move.setCalculationMode_("cubic");
  move.setDuration_(duration);
  move.setTimeOffset_(phaseOffset);
  move.setRepeatCount_(1000000);
  move.setRemovedOnCompletion_(false);
  move.setFillMode_("both");
  layer.addAnimation_forKey_(move, "r2.position");

  const rotate = cls("CABasicAnimation").animationWithKeyPath_("transform.rotation.z");
  rotate.setFromValue_(0);
  rotate.setToValue_(spinRate * duration);
  rotate.setDuration_(duration);
  rotate.setTimeOffset_(phaseOffset);
  rotate.setRepeatCount_(1000000);
  rotate.setRemovedOnCompletion_(false);
  rotate.setFillMode_("both");
  layer.addAnimation_forKey_(rotate, "r2.rotation");

  r2pLayers.push(layer);
}

function r2pStart() {
  try {
    if (r2pContainer) r2pStop();

    const hostWindow = r2pFindWindow();
    if (!hostWindow) {
      r2pLog("FAIL: no visible UIWindow");
      return;
    }
    const bounds = hostWindow.bounds();
    const width = Number(bounds[2]);
    const height = Number(bounds[3]);
    if (!(width > 0 && height > 0)) throw new Error("invalid window bounds " + String(bounds));

    const symbol = cls("UIImage").systemImageNamed_("snowflake");
    const tinted = symbol ? symbol.imageWithTintColor_(cls("UIColor").whiteColor()) : null;
    const image = tinted ? tinted.CGImage() : null;
    if (!image) throw new Error("SF Symbol snowflake image unavailable");

    const hostLayer = hostWindow.layer();
    const container = cls("CALayer").layer();
    if (!container) throw new Error("container CALayer unavailable");
    r2pContainer = container;
    container.setName_("com.snowtweak.r2.container");
    container.setFrame_(bounds);
    container.setMasksToBounds_(false);
    container.setZPosition_(10000);
    hostLayer.addSublayer_(container);
    whenGone(container, "setHidden:", 1);

    const random = r2pRandom((Math.floor(Date.now()) >>> 0) ^ 0x51A7E);
    const NSValueClass = cls("NSValue");
    const scale = Number(device.scale) || 3;
    for (let i = 0; i < 12; i++) {
      r2pMakeParticle(container, i, width, height, image, scale, random, NSValueClass);
    }
    r2pLog("PASS: built 12 CALayer particles; position keyframes and rotation animations attached");
    r2pLog("bounds=" + String(bounds) + " containerSublayers=" + String(r2pLayers.length));
  } catch (error) {
    r2pLog("FAIL: " + String(error));
    r2pStop();
  }
}

r2pLog("script evaluated; starting 12-particle R2 prototype");
r2pStart();
onSwitch(on => {
  if (on) r2pStart();
  else r2pStop();
});
