# SnowTweak — proto.16 diagnostic build 0.1.0-proto.16

This branch (`proto16-probe2-sibling-order`) is the proto.15 package plus one
**read-only** diagnostic: the Probe 2 v6 sibling-order sampler. The snowfall
payload, host selection, insertion order, keyframes, tint, alpha, lifecycle and
watcher are byte-identical to proto.15 — and proto.15's script was itself copied
byte-for-byte from the device-verified proto.13 package.

> Status: **not device verified**. proto.13 remains the known-good rollback
> point. Nothing here has been installed, published, or pushed.

## What this branch adds

Three pure insertions into the embedded script, and nothing else:

1. the Probe 2 v6 block, placed immediately before `function startPrototype()`;
2. a guarded `probe2.start()` right after `attachOrRefresh("start");` — so the
   first sample is guaranteed to happen after the six flakes exist;
3. a guarded `probe2.stop()` right after `stopGlassDiagnostics();` and before
   `removeFlakes();` — so the sampler is terminated before any host cleanup.

Both call sites are wrapped in `try { … } catch (e) { note("PROBE2 … isolated
error: " + String(e)); }`, so a failing probe cannot break start or stop.

The probe installs **no hooks** and performs **no view, layer, animation, frame,
alpha, tint or hierarchy write**. It only reads.

## What changed in the metadata

- `version`: `0.1.0-proto.15` → `0.1.0-proto.16`
- `description`: one sentence appended about the sampler
- `packages/com.snowtweak.jinsb.keyframe-proto-0.1.0-proto.16.json`: new manifest
- `source/tweaks/SnowTweak/tweak.js` and its `package.json`: kept in sync

## What to look for on the device

The probe samples every 2 s, 30 times, then stops itself.

| Log line | Meaning |
|---|---|
| `PROBE2 timer-started gen=1 handleKind=…` | the timer was armed; `handleKind` reports whether `every()` returned a function or an object with `.cancel()` |
| `PROBE2 sample=1 changed=1` | first snapshot, followed by the full hierarchy listing |
| `flakes=6/6` | all six flake views are attached to a parent |
| `deviceUnits=ok` / `out-of-range` / `unavailable` | whether `device.width/height` could be read and interpreted as points; anything other than `ok` skips the full-screen scan instead of guessing |
| `IDENTITY_SELFTEST_END ok=true` | the three-way identity self-test passed (same object via another bridge path, two flakes distinct, two `superview()` calls equal) |
| `PARENT#n`, `FLAKE#f siblingIndex=i/…`, `SIBLINGS_BEGIN`, `FULLSCREEN_SIBLING_INDICES=[…]` | the structural snapshot; compare `SIBLINGS_BEGIN` blocks between samples to see who changed index |
| `PROBE2 FAILED identity-pointer-incomplete` | a pointer could not be extracted, so the sibling order could not be verified — the sample is abandoned rather than downgraded to `order=na` |
| `PROBE2 FAILED sibling-order-unreadable` | `parent.subviews()` threw; the sample is abandoned |
| `PROBE2 FAILED identity-selftest-failed` | the identity self-test failed; sampling stops |
| `PROBE2 sample=N SAMPLE-ERROR <text> gen=…` | the sample itself threw (for example `device` is not defined) — diagnostics only, snow is unaffected; it never borrows the `changed=0/1` channel |
| `PROBE2 stop() gen=… keptHandles=…` | sampler terminated; `keptHandles` is non-zero only if a cancel call itself failed |

## How a throwing sample is reported

A sample that throws is reported as `PROBE2 sample=N SAMPLE-ERROR <text> gen=…`,
and **every** failing sample prints its own line — 30 attempts produce 30 error
lines, each carrying the concrete exception text.

An error never borrows the `changed=0`/`changed=1` channel and never enters
`lastSignature`. A session that starts failing and then recovers therefore
returns to `changed=0` on the first healthy sample instead of a spurious
`changed=1`.

Read the sample count before trusting a `changed=0` run: if the run reports
`SAMPLE-ERROR` lines, the sampler never produced a comparable signature.

## Pre-publish validation

Run from the repository root:

```sh
node tools/validate-jinsb-package.mjs \
  packages/com.snowtweak.jinsb.keyframe-proto-0.1.0-proto.16.json \
  repo.json \
  source/tweaks/SnowTweak/package.json
```

The validator uses Node's `vm.Script` parser. It catches syntax errors before
Jinsb receives the script, and checks version and exact script equality between
the package manifest and repository index.

## Byte identity with proto.15

The integration is insertion-only. Deleting the three recorded spans from the
proto.16 script reproduces the proto.15 script byte-for-byte: 18877 characters
removed, and both sides hash to
`b5d27a101b3558cb1256c21edcf65133e2a57cbb8c803b0ae4cc01cae67b8547`. The same
check covers `makeFlakes()`, `attachOrRefresh()`, the header constants and both
prototype bodies.

## History — proto.15 recovery build

proto.15 restored the exact JavaScript snowfall payload from the device-verified
proto.13 package: no host-selection, sibling-order, six-flake, keyframe, tint,
alpha, lifecycle or watcher behavior changed, and no Liquid Glass changes were
included. The proto.15 branch stays untouched at `2d2b01a` and remains the
rollback point if this diagnostic build misbehaves.
