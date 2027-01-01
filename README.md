# SnowTweak — Recovery Build 0.1.0-proto.15

This branch restores the exact JavaScript snowfall payload from the device-verified proto.13 package. The script body is copied byte-for-byte; no host-selection, sibling-order, six-flake, keyframe, tint, alpha, lifecycle, or watcher behavior is changed.

## What changed

- Versioned as 0.1.0-proto.15.
- The embedded Jinsb script is identical to proto.13.
- Added `tools/validate-jinsb-package.mjs` to parse-check the embedded JavaScript and verify that the package manifest, repository index, and source metadata agree before publishing.

## Pre-publish validation

Run from the repository root:

```sh
node tools/validate-jinsb-package.mjs \
  packages/com.snowtweak.jinsb.keyframe-proto-0.1.0-proto.15.json \
  repo.json \
  source/tweaks/SnowTweak/package.json
```

The validator uses Node's `vm.Script` parser. It catches syntax errors before Jinsb receives the script, and checks version and exact script equality between the package manifest and repository index.

## Validation status

- Embedded script: copied exactly from proto.13.
- JavaScript syntax: checked against the JavaScript parser during preparation.
- Manifest/index/source metadata consistency: checked after publishing.
- Physical-device verification: **not yet performed**. The previous proto.13 build remains the known-good rollback point.

No Liquid Glass changes are included in this recovery build.
