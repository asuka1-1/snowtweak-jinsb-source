# SnowTweak — Keyframe Prototype 0.1.0-proto.1

This is an isolated proof-of-concept branch. It does not replace or modify the existing alpha branches or the default branch.

## What it tests

- One non-interactive `CALayer` carrying the existing SF Symbol snowflake image.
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

Jinsb's script bridge converts JavaScript numeric arrays into Objective-C struct arguments. The prototype uses that for `CGPoint` via `NSValue.valueWithCGPoint:`, then passes an array of `NSValue` objects to `CAKeyframeAnimation.setValues:`. The exact selectors and runtime behavior still need device verification.

## Test scope

SpringBoard Home Screen / desktop only. This is a diagnostic prototype, not a release package.
