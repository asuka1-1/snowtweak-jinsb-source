# SnowTweak Glass Hierarchy Probe 0.1.0-probe.1

A separate, read-only Jinsb package for inspecting SpringBoard's Home Screen, floating Dock platter, and folder view hierarchy.

## Safety boundary

- Does not create, insert, remove, hide, recolor, resize, or animate views or layers.
- Does not call SpringBoard glass mutation methods such as `sbh_applyDockGlass` or `sbh_removeGlass`.
- Reads the Dock's `sbh_hasGlass` state only when available.
- Samples for at most 12 rounds, five seconds apart, then stops.
- Uses bounded subtree traversal and logs only when the hierarchy signature changes.
- Has a distinct package ID; it does not replace or update `com.snowtweak.jinsb.keyframe-proto` (proto.15).

## Test procedure

1. Leave SnowTweak proto.15 installed and enabled.
2. Install and enable this Glass Probe as a separate package.
3. Keep the Home Screen visible for the first sample.
4. During the next minute, open a folder, leave it open briefly, then close it. Do not change Dock or folder appearance settings.
5. Send the log lines beginning with `[SnowTweak][GlassProbe]`.

The log records window inventory, root view parent chains, sibling indices, Dock platter glass state, and bounded view subtrees. It is intended to establish where the actual glass-bearing views sit relative to the SnowTweak host.

## Interpretation limits

A view hierarchy and layer order do not by themselves prove the exact private compositor or refraction implementation. The probe gathers evidence to decide the next isolated experiment; it does not claim to identify every internal Liquid Glass render pass.
