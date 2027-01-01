# SnowTweak — Keyframe Prototype 0.1.0-proto.1

This is an isolated proof-of-concept branch. It does not replace or modify the existing alpha branches or the default branch.

## What it tests

- One non-interactive `CALayer` carrying the SF Symbol snowflake image.
- One `CAKeyframeAnimation` animating the layer's `position`.
- Three explicit points in the selected SpringBoard host layer's coordinate space: above the top edge, mid-screen, and below the bottom edge.
- A single 10-second downward pass with a deliberately small horizontal drift.
- Cleanup on switch-off and a 2-second window/bounds watcher.

## What it deliberately does not test

- No `CAEmitterLayer`.
- No JavaScript per-frame particle updates.
- No custom Objective-C subclass or `.dylib`.
- No multi-flake density or performance claim.
- No claim of device success: source inspection is not a substitute for testing on the target iOS/Jinsb build.

## Bridge assumptions checked against Jinsb source

The relevant bridge path is now source-verified:

1. Jinsb maps a JavaScript numeric array to a native struct argument when the Objective-C method signature expects a struct. This is the path used by `NSValue.valueWithCGPoint:` and `CALayer.setPosition:`.
2. Returned `NSValue` instances are imported as local value objects by reading `objCType` and their bytes.
3. When the JavaScript array is passed to `CAKeyframeAnimation.setValues:`, Jinsb recursively exports its elements. An `NSValue` is recreated in SpringBoard using `valueWithBytes:objCType:`, preserving its encoded value type and bytes.
4. `every()` callbacks run on Jinsb's private serial tweak queue. Calls made through the Objective-C proxy are routed by the bridge to SpringBoard's parked/main execution path; the callback itself is not the SpringBoard main thread.

This verifies the intended data-conversion route against the inspected Jinsb source. It does not prove that the target iOS build exposes every selector or that Core Animation displays the result correctly; those still require device verification.

## Test scope

SpringBoard Home Screen / desktop only. This is a diagnostic prototype, not a release package.
