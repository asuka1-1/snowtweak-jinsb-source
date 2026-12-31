// Experimental R2 motion renderer for SnowTweak.
// NOT loaded by package.json yet. This isolates the old SnowCore motion model
// and renders each particle with Core Animation keyframes (no JS frame loop).

const R2_COUNT = 48;
const R2_DT = 0.05;
const R2_SAMPLE_EVERY = 20; // 1.0 s; cubic interpolation keeps the bridge payload modest.
const R2_MAX_STEPS = 2400;
const R2_NS_VALUE = cls("NSValue");

function r2Rng(seed) {
  let state = (seed >>> 0) || 1;
  return function () {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    return (state >>> 0) / 4294967295;
  };
}
function r2Range(random, a, b) { return a + (b - a) * random(); }
function r2Clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function r2MakeTrack(width, height, random, gustPhase, gustStrength) {
  const kind = random() < 0.38 ? 1 : 0;
  const depth = r2Range(random, 0.25, 1.0);
  const size = kind
    ? r2Range(random, 1.0, 2.4)
    : r2Range(random, 3.0, 8.0) * (0.45 + 0.55 * depth);
  const margin = Math.max(12, size * 3);
  const x0 = r2Range(random, 0, width);
  const y0 = -margin;
  const vy = Math.min(100, r2Range(random, 13, 39) * (1.2 - 0.35 * depth));
  let vx = r2Range(random, -5, 5);
  let y = y0, x = x0;
  let phase = r2Range(random, 0, Math.PI * 2);
  const spin = r2Range(random, 0, Math.PI * 2);
  const spinV = r2Range(random, -0.7, 0.7);
  const alpha = r2Range(random, 0.28, 0.9) * (0.45 + 0.55 * depth);
  const values = [];
  const keyTimes = [];
  let t = 0, localGustPhase = gustPhase;
  values.push(R2_NS_VALUE.valueWithCGPoint_([x, y]));
  keyTimes.push(0);
  let steps = 0;

  while (y < height + margin && steps < R2_MAX_STEPS) {
    const dt = R2_DT;
    phase += dt * (0.35 + 1.1 * depth);
    localGustPhase += dt * 0.24;
    const gust = (Math.sin(localGustPhase)
      + Math.sin(localGustPhase * 0.43 + 1.7) * 0.22) * gustStrength;
    const depthFactor = 0.35 + 0.65 * depth;
    x += (vx + gust * depthFactor) * dt
      + Math.sin(phase) * dt * (3 + 3 * depth);
    y += vy * dt + Math.cos(localGustPhase * 0.7) * gust * 0.10 * depthFactor * dt;
    if (x < -12) x = width + 8;
    if (x > width + 12) x = -8;
    t += dt;
    steps++;
    if (steps % R2_SAMPLE_EVERY === 0) {
      values.push(R2_NS_VALUE.valueWithCGPoint_([x, y]));
      keyTimes.push(t);
    }
  }

  // End below the screen. The repeat jumps back above the screen, where the
  // discontinuity is invisible, and each flake starts a fresh fall.
  const duration = Math.max(R2_DT, t);
  const endPoint = R2_NS_VALUE.valueWithCGPoint_([x0, height + margin]);
  if (keyTimes[keyTimes.length - 1] >= duration) {
    values[values.length - 1] = endPoint;
  } else {
    values.push(endPoint);
    keyTimes.push(duration);
  }
  for (let i = 0; i < keyTimes.length; i++) keyTimes[i] = keyTimes[i] / duration;

  return {
    kind, depth, size, alpha, spin, spinV, x0, y0, duration,
    values, keyTimes,
    phaseOffset: random() * duration
  };
}

function r2AddParticle(container, track, snowImage, dotImage, index, scale) {
  const layer = cls("CALayer").layer();
  if (!layer) throw new Error("CALayer.layer unavailable");
  const diameter = track.kind ? track.size * 2.4 : track.size * 2.0;
  layer.setName_("com.snowtweak.r2.particle." + index);
  layer.setBounds_([0, 0, diameter, diameter]);
  layer.setPosition_([track.x0, track.y0]);
  layer.setContents_(track.kind ? dotImage : snowImage);
  layer.setContentsScale_(scale);
  layer.setOpacity_(track.alpha);
  layer.setZPosition_(track.depth * 20);
  container.addSublayer_(layer);

  const move = cls("CAKeyframeAnimation").animationWithKeyPath_("position");
  move.setValues_(track.values);
  move.setKeyTimes_(track.keyTimes);
  move.setCalculationMode_("cubic");
  move.setDuration_(track.duration);
  move.setRepeatCount_(1000000);
  move.setTimeOffset_(track.phaseOffset);
  move.setRemovedOnCompletion_(false);
  move.setFillMode_("both");
  layer.addAnimation_forKey_(move, "r2.position");

  if (Math.abs(track.spinV) > 0.001) {
    const rotate = cls("CABasicAnimation").animationWithKeyPath_("transform.rotation.z");
    rotate.setFromValue_(track.spin);
    rotate.setToValue_(track.spin + track.spinV * track.duration);
    rotate.setDuration_(track.duration);
    rotate.setRepeatCount_(1000000);
    rotate.setTimeOffset_(track.phaseOffset);
    rotate.setRemovedOnCompletion_(false);
    rotate.setFillMode_("both");
    layer.addAnimation_forKey_(rotate, "r2.rotation");
  }
  return layer;
}

function r2BuildScene(hostLayer, bounds, snowImage, dotImage, scale, seed) {
  const width = Number(bounds[2]), height = Number(bounds[3]);
  if (!(width > 0 && height > 0)) throw new Error("invalid scene bounds");
  const random = r2Rng(seed || 0x51A7E);
  const gustPhase = r2Range(random, 0, Math.PI * 2);
  const gustStrength = r2Range(random, 3.5, 6.5);
  const container = cls("CALayer").layer();
  if (!container) throw new Error("container CALayer unavailable");
  container.setName_("com.snowtweak.r2.container");
  container.setFrame_(bounds);
  container.setMasksToBounds_(false);
  container.setZPosition_(10000);
  hostLayer.addSublayer_(container);

  const count = Math.min(100, Math.max(24, R2_COUNT));
  for (let i = 0; i < count; i++) {
    const track = r2MakeTrack(width, height, random, gustPhase, gustStrength);
    r2AddParticle(container, track, snowImage, dotImage, i, scale);
  }
  return container;
}
