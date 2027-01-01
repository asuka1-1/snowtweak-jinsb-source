# SnowTweak — Keyframe Prototype 0.1.0-proto.12

This is an isolated proof-of-concept branch. It does not replace or modify the existing alpha branches or the default branch.

## What it tests

- One non-interactive `UIImageView` carrying the SF Symbol snowflake image, using its UIKit-managed backing `CALayer` for animation.
- Host is `SBRootFolderView`, the iOS 17+ Home Screen icon container, not a guessed top-level `UIWindow`.
- The flake is inserted immediately before the earliest `iconListViews` / dock child, so it should sit above earlier background siblings but behind icon pages and dock.
- The backing layer keeps default `zPosition` (zero); no elevated z-order can undo the view insertion order.
- One `CAKeyframeAnimation` animating the layer's `position`.
- Three explicit points in the selected SpringBoard host layer's coordinate space: above the top edge, mid-screen, and below the bottom edge.
- A single 10-second downward pass with a deliberately small horizontal drift.
- Host selection requires a visible `SBRootFolderView` in a visible key window that is currently key; there is no fallback host.
- One-time candidate inventory logs visibility, key-window status, root-controller presence, level, and bounds.
- Cleanup on switch-off and a 2-second window/bounds watcher.

## One-shot lifecycle cleanup (retained from proto.6)

The 10-second animation now schedules a one-shot `after(10.2, ...)` cleanup. The callback checks that the tweak is still enabled and that the captured view is still the current flake before removing its animations and view, preventing an old timer from removing a replacement after a host/bounds refresh. Jinsb's `whenGone(...)` is retained only as SpringBoard state restoration when Jinsb exits; it is not used as an animation-completion callback. The one-shot timer runs through Jinsb's private tweak queue and its Objective-C proxy calls are bridged to SpringBoard's execution path. This is source-verified, not device-verified.

## Bounded host watcher diagnostics (proto.7)

proto.6 already retried host selection every two seconds, but its diagnostic flags suppressed subsequent candidate inventories. proto.7 keeps the same eligibility gates and 2-second interval, records each sample's current candidate/window state, and stops after at most 20 samples (40 seconds) if no eligible host is found. It also stops the watcher immediately after a flake is attached. No key-window, visibility, bounds, or icon/dock gate is relaxed, and no fallback host is introduced. This revision is intended to distinguish a timer that is not firing from a Home Screen window that remains non-key; it is not a fix for either condition by itself.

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


## Wallpaper / icon compositing experiment

The earlier implementation attached a transparent overlay to the top of a `UIWindow` and raised it above all siblings. That can show wallpaper through transparent pixels, but it necessarily draws snow above icons. Jinsb's bundled Atria source identifies `SBRootFolderView` as the Home Screen view hosted by `SBRootFolderController` on iOS 17+ (its comment explicitly says this path was checked on iOS 27.2), and exposes `iconListViews` plus `dockView`. This prototype now uses that root view and inserts the flake immediately before the earliest icon/dock child. The intention is to place snow between earlier background siblings and the icons/dock. It is a source-grounded hierarchy strategy, not yet a device-confirmed statement about the wallpaper sibling order or clipping; candidate bounds, child descriptions and frames, parent-chain descriptions and frames, ancestor sibling lists (up to five levels), child counts, insertion index, and clipping flag are logged for verification.


The diagnostic now includes the immediate child order of up to five ancestors above `SBRootFolderView`, with a bounded list of sibling class descriptions and frames. This is intended to reveal whether a wallpaper-related view is a sibling behind or above the icon root. It is read-only inspection; it does not identify a wallpaper class by assumption. UIKit documents that subview index 0 is back-most, but warns that subviews of system-provided views are private and may change. This hierarchy technique therefore remains experimental and requires a device log before further placement changes.


## proto.5 candidate-gate diagnostics

This revision adds a per-candidate diagnostic record for `SBRootFolderView`: root hidden state and alpha, bounds, owning window description, window hidden/key status, and (when the existing eligibility gates pass) icon-list count, dock presence, and subview count. Getter failures are reported with the getter name. The existing visibility, key-window, bounds, icon/dock matching, insertion, and animation behavior is intentionally unchanged. No fallback host is introduced. The purpose is to identify exactly why the candidate found in proto.4 was rejected before changing any placement logic.


## Ancestor-aware icon and dock insertion (proto.7)

真机 proto.7 证明 bounded watcher 每两秒正常采样，但在五次 `windowKey=true` 的候选中，`iconLists=4`、`dock=true`、`subviews=5` 同时成立，旧逻辑仍因只比较逻辑目标与 root 的直接 subviews 而全部拒绝。proto.7 不改变可见窗口/key-window 门槛，也不引入 fallback；它会对每个 `iconListViews` 和 `dockView` 沿 `superview()` 向上最多 12 层，解析出它们位于 `SBRootFolderView` 下的直接子视图，再用该直接子视图计算插入位置。日志会逐项输出目标祖先链和对应 direct-child index。只有至少一个 icon-list 目标以及存在时的 dock 都能解析到 root 的直接子视图，才允许创建雪花；否则以 `protected-host-ancestor-unresolved` 明确拒绝。此版本是针对 proto.7 日志的最小宿主层级修正，仍需真机验证。

## Ancestor-aware icon and dock insertion (proto.8)

真机 proto.7 证明 bounded watcher 每两秒正常采样，但在五次 `windowKey=true` 的候选中，`iconLists=4`、`dock=true`、`subviews=5` 同时成立，旧逻辑仍因只比较逻辑目标与 root 的直接 subviews 而全部拒绝。proto.8 不改变可见窗口/key-window 门槛，也不引入 fallback；它会对每个 `iconListViews` 和 `dockView` 沿 `superview()` 向上最多 12 层，解析出它们位于 `SBRootFolderView` 下的直接子视图，再用该直接子视图计算插入位置。日志会逐项输出目标祖先链和对应 direct-child index。只有至少一个 icon-list 目标以及存在时的 dock 都能解析到 root 的直接子视图，才允许创建雪花；否则以 `protected-host-ancestor-unresolved` 明确拒绝。此版本是针对 proto.7 日志的最小宿主层级修正，仍需真机验证。


## Explicit white snowflake tint (proto.9)

proto.8 successfully selected the Home Screen root and attached the one-shot UIImageView on-device. The reported flake appeared blue even though the source image was created with a white tint. proto.9 keeps the host selection, ancestor-aware insertion, animation path, timing, and cleanup unchanged; it additionally sets the UIImageView's `tintColor` explicitly to the same white UIColor used to create the tinted UIImage. This isolates the color correction from all host and animation behavior. It is not yet device-verified.


## Continuous six-flake keyframe snowfall (proto.10)

proto.9 is the on-device verified white single-flake baseline. proto.10 keeps its validated `SBRootFolderView` selection, ancestor-aware insertion, white UIImageView rendering, and CAKeyframeAnimation approach. It creates six independently animated flakes, distributed across the screen with subtle per-flake horizontal drift and different fall durations (8.4–11.3 seconds). Each animation loops for a long finite count; stopping the tweak removes every animation and view. This revision deliberately avoids CAEmitterLayer, per-frame JavaScript, host fallback, and key-window gate changes. It is an experimental multi-flake step and requires device verification.

## proto.11 — read-only Liquid Glass hierarchy diagnostics

proto.11 is based on the device-confirmed proto.10 behavior: six white UIImageViews with independent looping CAKeyframeAnimations remain attached to the same validated SBRootFolderView insertion point. This revision does not alter particle count, image, tint, alpha, bounds, animation values, view order, zPosition, or host selection.

A bounded read-only sampler runs every two seconds for at most 30 samples (60 seconds). It records UIWindow inventory and window levels; exact-class matches for SBFloatingDockPlatterView and SBFolderView; each target's ancestor chain, frame/bounds, visibility, alpha, backing-layer zPosition, sibling index and bounded sibling descriptions; plus the same information for SBRootFolderView and the six snowflake views. It emits a new snapshot only when the hierarchy signature changes. Turning the tweak off cancels the sampler.

The goal is to capture the Home Screen and an opened folder while the same diagnostic window is active, then determine whether the glass platter/folder content and snowfall share a UIWindow and how their view ancestry relates. These are runtime observations, not assumptions based on class names. Exact-class views(...) discovery may return zero if the target class is not exposed by the current SpringBoard/Jinsb runtime. No placement experiment or glass effect is attempted in proto.11. This remains an experimental diagnostic package and is not yet device-verified.


## proto.12 — strict host resolution and sibling-order verification

proto.12 is based on the proto.11 diagnostic branch. It retains the six white UIImageViews, their independent CAKeyframeAnimations, the existing start positions, drift values, durations, tint, alpha, and SpringBoard host-selection visibility/key-window gates. It does not change the animation path or particle count.

The host gate is stricter: every entry returned by `iconListViews` must independently resolve through its superview chain to a direct child of the selected `SBRootFolderView`; if a dock view exists, it must resolve too. Missing, ambiguous, or out-of-order protected children cause a safe refusal rather than a partial attachment. Before attaching, the code confirms every protected child is present after the planned insertion index. After each flake is inserted, it reads back the actual `subviews` array and verifies that the flake is a direct child and remains behind every protected icon/dock child. Any failed check aborts and removes the flakes created in that attempt.

This is a defensive host-ordering correction motivated by the proto.11 hierarchy evidence. It does not claim to identify the previously truncated sibling at index 6, nor does it prove Liquid Glass compositor behavior. The six-flake animation remains experimental and requires device verification. The default branch and proto.10 are unchanged.
