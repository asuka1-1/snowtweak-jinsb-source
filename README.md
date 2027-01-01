# SnowTweak — Keyframe Prototype 0.1.0-proto.3

This is an isolated proof-of-concept branch. It does not replace or modify the existing alpha branches or the default branch.

## What it tests

- One non-interactive `UIImageView` carrying the SF Symbol snowflake image, using its UIKit-managed backing `CALayer` for animation.
- Host is `SBRootFolderView`, the iOS 17+ Home Screen icon container, not a guessed top-level `UIWindow`.
- The flake is inserted immediately before the earliest `iconListViews` / dock child, so it should sit above earlier background siblings but behind icon pages and dock.
- The backing layer keeps default `zPosition` (zero); no elevated z-order can undo the view insertion order.
- One `CAKeyframeAnimation` animating the layer's `position`.
- Three explicit points in the selected SpringBoard host layer's coordinate space: above the top edge, mid-screen, and below the bottom edge.
- A single 10-second downward pass with a deliberately small horizontal drift.
- Host selection requires an active key window with a root view controller; there is no lowest-level fallback.
- One-time candidate inventory logs visibility, key-window status, root-controller presence, level, and bounds.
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
3. A returned `NSValue` is copied into a local value object by the bridge. When the JavaScript array is passed to `CAKeyframeAnimation.setValues:`, Jinsb recursively exports its elements and recreates each `NSValue` in SpringBoard using `valueWithBytes:objCType:`, preserving its encoded value type and bytes.
4. `every()` callbacks run on Jinsb's private serial tweak queue. Calls made through the Objective-C proxy are routed by the bridge to SpringBoard's parked/main execution path; the callback itself is not the SpringBoard main thread.

A further pointer audit found that `CGImage` is returned through a raw-pointer path, while JavaScript numbers passed as Objective-C object arguments become `NSNumber` objects. To avoid relying on pointer-width/address heuristics, this prototype now gives the `UIImage` directly to `UIImageView` and animates the view's backing layer. This verifies the intended data-conversion route against the inspected Jinsb source. It does not prove that the target iOS build exposes every selector or that Core Animation displays the result correctly; those still require device verification.

## Test scope

SpringBoard Home Screen / desktop only. This is a diagnostic prototype, not a release package.


## Host-window selection safeguard

The Jinsb `views("UIWindow")` helper enumerates visible internal SpringBoard windows, not just a single desktop window. The earlier lowest-`windowLevel` heuristic was therefore unsafe. This prototype now fails closed unless a visible candidate reports both `isKeyWindow` and a non-null `rootViewController`; it logs a one-time candidate inventory and uses the lowest level only among candidates that pass those checks. This is a conservative selection heuristic, not proof that every iOS 27.2 SpringBoard configuration exposes the Home Screen window this way. Device validation is still required before relying on it.


## Wallpaper / icon compositing experiment

The earlier implementation attached a transparent overlay to the top of a `UIWindow` and raised it above all siblings. That can show wallpaper through transparent pixels, but it necessarily draws snow above icons. Jinsb's bundled Atria source identifies `SBRootFolderView` as the Home Screen view hosted by `SBRootFolderController` on iOS 17+ (its comment explicitly says this path was checked on iOS 27.2), and exposes `iconListViews` plus `dockView`. This prototype now uses that root view and inserts the flake immediately before the earliest icon/dock child. The intention is to place snow between earlier background siblings and the icons/dock. It is a source-grounded hierarchy strategy, not yet a device-confirmed statement about the wallpaper sibling order or clipping; candidate bounds, child counts, insertion index, and clipping are logged for verification.
