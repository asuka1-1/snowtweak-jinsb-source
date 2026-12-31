// SnowTweak R2 alpha.3 — conservative, manually-triggered home-screen smoke test.
// IMPORTANT: installation/startup is inert. Effects begin only after an explicit OFF -> ON toggle.
// Attach only to a visible SBRootFolderView; never search for or attach to a generic UIWindow.

const R2A3_COUNT = 3;
let r2a3Container = null;
let r2a3Layers = [];

function r2a3Log(message) {
  try { log("[SnowTweak][R2A3] " + message); } catch (_) {}
}

function r2a3Random(seed) {
  let state = (seed >>> 0) || 0xA31CE;
  return function () {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function r2a3Between(random, min, max) {
  return min + (max - min) * random();
}

function r2a3Stop() {
  try {
    if (r2a3Container) r2a3Container.removeFromSuperlayer();
  } catch (error) {
    r2a3Log("cleanup warning: " + String(error));
  }
  r2a3Container = null;
  r2a3Layers = [];
  r2a3Log("STOP: overlay detached");
}

function r2a3FindHomeRoot() {
  let candidates = [];
  try {
    candidates = views("SBRootFolderView") || [];
  } catch (error) {
    r2a3Log("home-root query failed: " + String(error));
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

function r2a3MakeParticle(container, index, width, height, image, scale, random, NSValueClass) {
  const size = r2a3Between(random, 4, 7);
  const alpha = r2a3Between(random, 0.62, 0.88);
  const x0 = r2a3Between(random, size, Math.max(size + 1, width - size));
  const y0 = -size - r2a3Between(random, 0, height * 0.45);
  const speed = r2a3Between(random, 22, 34);
  const duration = (height + size - y0) / speed;
  const drift = r2a3Between(random, -12, 12);
  const sway = r2a3Between(random, 3, 8);
  const phase = r2a3Between(random, 0, Math.PI * 2);
  const x1 = x0 + drift * 0.30 + Math.sin(phase + Math.PI * 0.7) * sway;
  const x2 = x0 + drift * 0.68 + Math.sin(phase + Math.PI * 1.4) * sway;
  const x3 = x0 + drift;

  const layer = cls("CALayer").layer();
  if (!layer) throw new Error("CALayer unavailable for particle " + index);
  layer.setName_("com.snowtweak.r2a3.particle." + index);
  layer.setBounds_([0, 0, size, size]);
  layer.setPosition_([x0, y0]);
  layer.setContents_(image);
  layer.setContentsScale_(scale);
  layer.setOpacity_(0);
  layer.setZPosition_(index + 1);
  container.addSublayer_(layer);

  const move = cls("CAKeyframeAnimation").animationWithKeyPath_("position");
  move.setValues_([
    NSValueClass.valueWithCGPoint_([x0, y0]),
    NSValueClass.valueWithCGPoint_([x1, height * 0.30]),
    NSValueClass.valueWithCGPoint_([x2, height * 0.68]),
    NSValueClass.valueWithCGPoint_([x3, height + size])
  ]);
  move.setKeyTimes_([0, 0.30, 0.68, 1]);
  move.setCalculationMode_("linear");
  move.setDuration_(duration);
  move.setRepeatCount_(1000000);
  move.setRemovedOnCompletion_(false);
  move.setFillMode_("both");
  layer.addAnimation_forKey_(move, "r2a3.position");

  const fade = cls("CAKeyframeAnimation").animationWithKeyPath_("opacity");
  fade.setValues_([0, alpha, alpha, 0]);
  fade.setKeyTimes_([0, 0.08, 0.88, 1]);
  fade.setCalculationMode_("linear");
  fade.setDuration_(duration);
  fade.setRepeatCount_(1000000);
  fade.setRemovedOnCompletion_(false);
  fade.setFillMode_("both");
  layer.addAnimation_forKey_(fade, "r2a3.opacity");

  const rotate = cls("CABasicAnimation").animationWithKeyPath_("transform.rotation.z");
  rotate.setFromValue_(0);
  rotate.setToValue_(r2a3Between(random, -1.5, 1.5));
  rotate.setDuration_(duration);
  rotate.setRepeatCount_(1000000);
  rotate.setRemovedOnCompletion_(false);
  rotate.setFillMode_("both");
  layer.addAnimation_forKey_(rotate, "r2a3.rotation");

  r2a3Layers.push(layer);
  r2a3Log("particle " + index + " size=" + size.toFixed(1)
    + " duration=" + duration.toFixed(1) + " drift=" + drift.toFixed(1));
}

function r2a3Start() {
  if (r2a3Container) {
    r2a3Log("START ignored: already attached");
    return;
  }

  try {
    const homeRoot = r2a3FindHomeRoot();
    if (!homeRoot) {
      r2a3Log("WAIT: no visible SBRootFolderView; nothing attached");
      return;
    }

    const bounds = homeRoot.bounds();
    const width = Number(bounds[2]);
    const height = Number(bounds[3]);
    if (!(width > 0 && height > 0)) throw new Error("invalid home-root bounds");

    const symbol = cls("UIImage").systemImageNamed_("snowflake");
    const tinted = symbol ? symbol.imageWithTintColor_(cls("UIColor").whiteColor()) : null;
    const image = tinted ? tinted.CGImage() : null;
    if (!image) throw new Error("SF Symbol snowflake image unavailable");

    const container = cls("CALayer").layer();
    if (!container) throw new Error("container CALayer unavailable");
    r2a3Container = container;
    container.setName_("com.snowtweak.r2a3.home-container");
    container.setFrame_(bounds);
    container.setMasksToBounds_(false);
    container.setZPosition_(10000);
    homeRoot.layer().addSublayer_(container);

    const random = r2a3Random(0xA31CE);
    const NSValueClass = cls("NSValue");
    const scale = Number(device.scale) || 3;
    for (let i = 0; i < R2A3_COUNT; i++) {
      r2a3MakeParticle(container, i, width, height, image, scale, random, NSValueClass);
    }

    r2a3Log("PASS: attached " + r2a3Layers.length + " particles to SBRootFolderView");
  } catch (error) {
    r2a3Log("FAIL: " + String(error));
    r2a3Stop();
  }
}

// Jinsb may mark a newly installed package enabled and evaluate this file immediately.
// Do not create layers here. Require a real OFF -> ON user toggle before starting.
r2a3Log("script loaded safely; waiting for explicit OFF -> ON toggle");
onSwitch(on => {
  if (on) r2a3Start();
  else r2a3Stop();
});
