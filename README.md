# SnowTweak — Keyframe Prototype 0.1.0-proto.13

This is an isolated diagnostic/fix branch based on proto.12. It does not modify the default branch or the previously validated proto.10 baseline.

## What changed from proto.12

The proto.12 pre-insertion ordering check contained a contradiction: it chose the minimum protected-child index as `insertIndex`, then rejected any protected child whose index was less than or equal to that same minimum. At least one protected child must equal the minimum, so every otherwise-eligible host was rejected.

proto.13 corrects that check. A protected child is valid when its current index is at or after the insertion point; the check still rejects a missing child or one before the insertion point. Multiple logical icon lists and the Dock may legitimately resolve to the same direct wrapper child under `SBRootFolderView`, so duplicate wrapper targets are allowed.

The diagnostic rejection line now includes `targetPaths` so the resolved wrapper ancestry and child indices can be audited. The post-insertion check remains strict: every protected child must still be present and strictly above each inserted flake in UIKit sibling order.

## Preserved behavior

- Six white, non-interactive snowflake UIImageViews.
- Same proto.10/proto.12 keyframe values, x/y start distribution, small drift, durations, size, tint, and alpha.
- Same visible, key-window `SBRootFolderView` host gate.
- All icon lists must resolve; if a Dock view exists, it must resolve.
- No CAEmitterLayer, JS per-frame loop, custom Objective-C subclass, or dylib.
- Cleanup and Jinsb lifecycle behavior retained.

## Validation status

Static source/package/index consistency is checked after publishing. This branch has not yet been verified on a physical device. Install only this branch's proto.13 package for the next test; do not run multiple packages with the same tweak ID simultaneously.
