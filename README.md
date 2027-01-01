# SnowTweak — Glass Compositor Diagnostics 0.1.0-proto.14

This isolated branch is based on the working proto.13 snowfall implementation. It is a **read-only diagnostic build**: it does not change the six flakes' host, sibling insertion index, positions, keyframe values, duration, tint, alpha, or lifecycle behavior.

## Diagnostic additions

- Dumps up to 64 sibling entries rather than truncating at the first 10.
- Records a bounded descendant tree (depth 5, maximum 64 nodes) for each discovered `SBFloatingDockPlatterView`.
- Reads each snowflake's installed `snow-fall-loop` animation: keyPath, values, keyTimes, duration, beginTime, repeatCount, repeatDuration, calculationMode, removedOnCompletion, and fillMode.
- Continues to sample `SBFolderView`, `SBRootFolderView`, platter ancestry, owning windows, and window summaries.
- Samples every 2 seconds for at most 30 samples; unchanged snapshots are not re-logged.

## Safety and limitations

- No view is reparented, reordered, recolored, resized, or made more/less opaque.
- No animation is replaced or modified.
- The platter subtree walk is bounded to avoid unbounded hierarchy traversal.
- Exact class lookup may return zero if the runtime does not expose a private class through Jinsb's `views()` query.
- Reading a view tree does not reveal the compositor's private material sampling implementation; it gives us hierarchy and animation evidence to guide the next controlled experiment.

## Validation status

Source, package manifest, and repository index are kept in sync. **This branch has not been verified on a physical device.** Keep proto.13 available as the known-good rollback version. Do not install multiple packages with the same tweak ID simultaneously.
