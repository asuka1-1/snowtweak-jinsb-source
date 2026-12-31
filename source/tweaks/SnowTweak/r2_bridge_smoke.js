// R2 bridge smoke test for Jinsb.
// Experimental only: this file is NOT loaded by the published repo.json.
// It deliberately creates one snowflake layer and one position keyframe animation.

let r2SmokeContainer = null;
let r2SmokeLayer = null;

function r2SmokeLog(message) {
  try { log("[SnowTweak][R2Smoke] " + message); } catch (_) {}
}

function r2SmokeRead(object, selector) {
  try { return String(object[selector]()); }
  catch (error) { return "unavailable: " + String(error); }
}

function r2RunBridgeSmoke() {
  try {
    if (r2SmokeContainer) r2StopBridgeSmoke();
    const windows = views("UIWindow");
    let hostWindow = null;
    for (const candidate of windows || []) {
      try {
        const b = candidate.bounds();
        if (!candidate.isHidden() && b && b.length >= 4 && b[2] > 0 && b[3] > 0) {
          hostWindow = candidate;
          break;
        }
      } catch (_) {}
    }
    if (!hostWindow) {
      r2SmokeLog("FAIL: no visible UIWindow");
      return;
    }

    const bounds = hostWindow.bounds();
    const width = Number(bounds[2]);
    const height = Number(bounds[3]);
    const image = cls("UIImage").systemImageNamed_("snowflake");
    const tinted = image ? image.imageWithTintColor_(cls("UIColor").whiteColor()) : null;
    const cgImage = tinted ? tinted.CGImage() : null;
    if (!cgImage) {
      r2SmokeLog("FAIL: SF Symbol image unavailable");
      return;
    }

    const NSValueClass = cls("NSValue");
    const start = NSValueClass.valueWithCGPoint_([width * 0.25, -24]);
    const middle = NSValueClass.valueWithCGPoint_([width * 0.75, height * 0.5]);
    const end = NSValueClass.valueWithCGPoint_([width * 0.35, height + 24]);
    const values = [start, middle, end];
    const keyTimes = [0, 0.5, 1];

    r2SmokeContainer = cls("CALayer").layer();
    r2SmokeContainer.setName_("com.snowtweak.r2.smoke.container");
    r2SmokeContainer.setFrame_(bounds);
    r2SmokeContainer.setMasksToBounds_(false);
    r2SmokeContainer.setZPosition_(10000);
    hostWindow.layer().addSublayer_(r2SmokeContainer);

    whenGone(r2SmokeContainer, "setHidden:", 1);

    r2SmokeLayer = cls("CALayer").layer();
    r2SmokeLayer.setName_("com.snowtweak.r2.smoke.flake");
    r2SmokeLayer.setBounds_([0, 0, 28, 28]);
    r2SmokeLayer.setPosition_([width * 0.25, -24]);
    r2SmokeLayer.setContents_(cgImage);
    r2SmokeLayer.setContentsScale_(Number(device.scale) || 3);
    r2SmokeLayer.setOpacity_(0.9);
    r2SmokeContainer.addSublayer_(r2SmokeLayer);

    const animation = cls("CAKeyframeAnimation").animationWithKeyPath_("position");
    animation.setValues_(values);
    animation.setKeyTimes_(keyTimes);
    animation.setCalculationMode_("linear");
    animation.setDuration_(4);
    animation.setRepeatCount_(1000);
    animation.setRemovedOnCompletion_(false);
    animation.setFillMode_("both");
    r2SmokeLayer.addAnimation_forKey_(animation, "r2.smoke.position");

    r2SmokeLog("PASS: NSValue CGPoint objects created; valuesCount=" + values.length);
    r2SmokeLog("PASS: keyTimesCount=" + keyTimes.length);
    r2SmokeLog("PASS: addAnimation_forKey_ returned without error");
    r2SmokeLog("containerSublayers=" + r2SmokeRead(r2SmokeContainer, "sublayers"));
    r2SmokeLog("flakePosition=" + r2SmokeRead(r2SmokeLayer, "position"));
  } catch (error) {
    r2SmokeLog("FAIL: " + String(error));
  }
}

function r2StopBridgeSmoke() {
  try { if (r2SmokeContainer) r2SmokeContainer.removeFromSuperlayer(); } catch (_) {}
  r2SmokeContainer = null;
  r2SmokeLayer = null;
  r2SmokeLog("stopped and detached");
}

r2SmokeLog("script evaluated; running one-particle bridge smoke test");
r2RunBridgeSmoke();
onSwitch(on => {
  if (on) r2RunBridgeSmoke();
  else r2StopBridgeSmoke();
});
