# SnowTweak — proto.17 P0 read-only observer 0.1.0-proto.17

> P0 revision 3: a sample requires all six flakes attached to one parent, a
> partial set stops the window, a read failure names its call site, an unnamed
> container is an explicit `UNKNOWN` that can never bridge two violations, an
> identity is only claimed between two parsed pointers, and the cached
> `contentVisibility` child is revalidated against its container on every tick.

This branch (`proto17-p0-readonly`) is the proto.16 package plus **one**
addition: the proto.17 P0 sibling-order observer. It is read-only. The snowfall
payload, host selection, insertion order, keyframes, tint, alpha, lifecycle and
watcher are byte-identical to proto.16, which is itself proto.15 plus the
Probe 2 sampler.

> Status: **not device verified**. proto.13 remains the known-good rollback
> point. Nothing here has been installed, published or pushed.

## What this branch adds

Three pure insertions into the embedded script, and nothing else:

1. the `const proto17 = (function () { … })();` block, placed after the Probe 2
   block and immediately before `function startPrototype()`;
2. a guarded `proto17.start()` inside `startPrototype()`, after
   `attachOrRefresh("start");` and after `probe2.start()` — so the first tick
   always happens after the six flakes exist;
3. a guarded `proto17.stop("stop-prototype")` inside `stopPrototype()`, after
   `probe2.stop()` and before the watcher cancel and `removeFlakes();` — so the
   observer is terminated before any host cleanup runs.

Both call sites are wrapped in
`try { … } catch (e) { note("PROTO17 … isolated error: " + String(e)); }`, so a
failing observer cannot break start or stop.

The observer installs **no hooks**, arms **one** timer, and performs **no view,
layer, animation, frame, alpha, tint or hierarchy write**. Everything it reports
comes from reading the object description, `superview()`, `subviews()` and
`frame()`.

Read-only is **not** the same as risk-free: the jinsb pump can stall (the device
log already shows `[PUMP] main: no answer within 30000 ms`), so the observer is
built to stay bounded rather than to assume it is free:

* one description cache per tick, so a sibling printed twice is read once;
* `frame()` is read only on the epoch / violation dumps, never on a plain tick;
* `subviews()` on the container is resolved once per epoch, not once per tick;
* an ambiguous container verdict is cached per sibling set instead of re-scanned
  every tick;
* a hard budget of 128 bridge calls per tick: crossing it logs
  `FAILED read-budget-exceeded` and stops the window;
* every tick reports what it actually cost (`calls=`, `desc=`, `chars=`,
  `subviews=`), so the pump load is measured on the device, not assumed.

## Bounded window

| Property | Value |
|---|---|
| interval | 2 s |
| window | 90 ticks (about 180 s), then it stops itself with `reason=window-complete` |
| transition silence | 3 ticks after a parent / rebuild / folder / page / visibility change |
| violation counting | a tick counts only outside the silence window |
| no-host limit | 10 consecutive ticks without a resolvable parent → `reason=no-host` |
| call budget | 128 bridge calls per tick; over budget → `reason=read-budget` |
| read cost | a steady tick costs 27 calls and 13 description reads on the mock host; the three `VIS_RESOLVE_MAX` scans of an unnameable container cost 4 calls each |
| sample validity | only `flakes=6/6` with one shared parent produces a sample |

## What to look for on the device

| Log line | Meaning |
|---|---|
| `PROTO17 timer-started gen=1 interval=2s maxTicks=90 handleKind=…` | the timer was armed; `handleKind` reports whether `every()` returned a function or an object with `.cancel()` |
| `PROTO17 p0 tick=N/90 … state=OBSERVE` | one observation tick, followed by four evidence lines |
| `  parent=0x… class=SBRootFolderView folder=<uuid> page=<n> vis=<v> visState=<ok\|stale\|unknown\|none> siblings=<n>` | the shared parent, its folder UUID, page index, what the icon scroll view reports for `contentVisibility`, and whether that value came from a child revalidated against the live container this tick |
| `  container=0x… cIndex=<n> flakes=6/6 idx=[…] order=<f…> orderOK=<0/1> baseline=<f…>` | the icon content container and where each of the six flakes sits |
| `  nonFlake=[0x…,…] len=<n>` | the complete ordered pointer list of the non-flake siblings: this is what must never be reordered |
| `  flags belowC=<0/1/?> contig=<0/1> violated=<0/1> unknown=<0/1> transition=<…> calls=<n> desc=<n> chars=<n> subviews=<n>` | `belowC=1` means all six flakes are drawn under the icon container, i.e. healthy; `unknown=1` means the container could not be named, which is neither healthy nor a violation |
| `order=f5f4f3f2f1f0` | the real device order: the script inserts all six at `insertIndex`, so the last one inserted ends up first |
| `EPOCH#n transition=…` + `SIBLINGS_BEGIN … SIBLINGS_END` | a context change, followed by a full sibling dump with `role=flake/container/other` |
| `VIOLATION_BEGIN streak=1 total=…` + `SIBLINGS_BEGIN …` | the first tick of a violation streak, with the exact sibling list at that moment |
| `PROTO17 FAILED flake-incomplete … reason=flake-partial-attached\|flake-slot-empty\|flake-set-incomplete` | the six-flake set is incomplete, so no hierarchy sample exists; the window stops instead of reporting a tick that looks normal |
| `PROTO17 sample=N/90 flakes=0/6 all-unattached slots=[…]` | nobody is attached yet: an absence that is waited out (10 ticks), never counted |
| `CONTAINER_UNKNOWN tick=… streak reset` | the container could not be resolved; the violation streak is cleared so no violation can be counted across the gap |
| `PROTO17 FAILED read-error … where=…` | a read threw (or returned an unavailable value); `where` names the failing call, and the window stops instead of reporting a half-observed tick |
| `PROTO17 FAILED read-budget-exceeded … calls=… budget=128` | the tick crossed the read budget; the window stops |
| `VIS_CACHE_INVALID tick=… reason=detached\|superview-changed` | the cached `contentVisibility` child is no longer a child of the container: the value is dropped and rebuilt from the live tree |
| `VIS_UNRESOLVED` / `VIS_UNKNOWN … attempts=3` | no child of the container reports `contentVisibility`; after three scans the negative verdict is cached and `vis` is reported as `?` until the container is re-resolved or the context changes |
| `PROTO17 FAILED identity-unavailable … where=… object=…` | a required object (a flake, the parent, a sibling, the container) produced no parseable pointer; two unparsed values are never compared and the window stops |
| `PROTO17 FAILED identity-inconsistent … reason=…` | contradictory identity (`flakes-share-different-parents`, `flake-missing-from-parent-siblings`, `duplicate-sibling-slot`, `identity-selftest-failed`); the window stops |
| `PROTO17 stop() reason=… ticks=… totalViolations=… keptHandles=…` | observer terminated; `keptHandles` is non-zero only if a cancel call itself failed |

`belowC` is reported as `?` when the container cannot be identified uniquely
(`CONTAINER_AMBIGUOUS`) or a candidate scan fails the class pre-filter, and it is
never guessed. `belowC=?` never counts as healthy: it resets the streak and is
reported as `state=UNKNOWN`.

## Pre-publish validation

Run from the repository root:

```sh
node tools/validate-jinsb-package.mjs \
  packages/com.snowtweak.jinsb.keyframe-proto-0.1.0-proto.17.json \
  repo.json \
  source/tweaks/SnowTweak/package.json
```

The validator uses Node's `vm.Script` parser. It catches syntax errors before
Jinsb receives the script, and checks version and exact script equality between
the package manifest and repository index.

## Byte identity with proto.16

The integration is insertion-only: three spans, 44140 characters in total
(43679 + 261 + 200). Deleting all three from the proto.17 script reproduces the
proto.16 script byte-for-byte — 42988 characters, sha256
`f6a36545ef2d495c1e9d0d16771736cce004a951f87dd45f52e515664849aa80`. The proto.17
script itself is 87128 characters, sha256
`1845887e26616e8195deb3adc25d5cdf98b10ce3ec6a4e0ed8c41093928f254a`.

The same audit also confirms that `makeFlakes()`, `attachOrRefresh()`,
`removeFlakes()`, the six `FLAKE_*` constants and the proto.16 Probe 2 block are
unchanged, and that `startPrototype()` / `stopPrototype()` differ only by the
appended call sites.

## History — proto.17 P0 revision 7

v7 fixes the order inside `readChildren()`. v6 checked the object first and only
then validated the kind, so a null view carrying a bad kind was reported as
`empty object` instead of `scan-kind` — the cheap defect masked the real one. The
kind is now validated first (`scanCapFor`), the object is checked second, the
ledger is charged third, and the child list is read last. Validating the kind and
spending a scan are two separate statements: `chargeScan(kind, base, cap)` receives
the already-validated cap, so no path can charge a kind that was never accepted.

A null view therefore costs nothing — no slot is spent until the object passes its
check — and, because the kind is judged before the object, `readChildren(null, …)`
with no kind reports `scan-kind … missing kind=undefined`. A view whose
`subviews()` then throws has still spent its slot: that is a real read attempt.
The four call sites, all caps, the 128-read per-tick budget, the 256-child list cap
and the read-only promise are unchanged.

## History — proto.17 P0 revision 6

v6 closes one hole v5 left open in its own accounting. `chargeScan()` began with
`if (!scanKind) return;`, so a `readChildren()` call with no kind read the container
for free, and `scanCapFor()` answered any unrecognised string with `MAX_TICKS`,
i.e. an unknown kind silently borrowed the parent budget. Neither path is reachable
from the four call sites, but both contradicted the stated invariant.

The kind is now a closed set — `SCAN_CAP = { parent, candidate, shape, vis }` — and
`scanCapFor()` refuses anything else: `undefined`, `null`, `""`, a misspelt name, a
wrong-case name and any non-string each throw before a ledger is touched and before
`view` is inspected, so the object is never read. The failure carries
`proto17ScanKind`, and `tick()` reports it as `FAILED scan-kind … where=
readChildren(scanKind) object=…` and stops the window through a new `scan-kind`
reason, distinct from `scan-overrun`. `SCAN_CAP` is looked up with
`hasOwnProperty`, so there is no default and no fallback budget left to borrow.

The four call sites, every cap, the 128-read per-tick budget, the 256-child list
cap and the read-only promise are unchanged; a healthy window still reports
`scans=candN/12,shapeN/90,visN/12` and never reaches the new branch.

## History — proto.17 P0 revision 5

v5 fixes the accounting, not the observation. v4 had one 12-scan counter and called
it the window's container-scan bound, but only the visibility-resolution path drew
from it: the candidate probe in `looksLikeContainer()` and the per-tick structure
re-check read the container's children off the books. A 90-tick window with a
resolved value therefore performed up to 89 uncharged container reads while the
counter still said 1.

Reading a container's children is now three named acts, each with its own absolute
window ledger: a **candidate** probe (12), a **shape** re-check (one per tick, so 90)
and a **visibility** resolution (12). The parent's own sibling list is a fourth,
separate ledger at exactly one per tick. `readChildren(view, where, kind)` charges
the ledger before the bridge call, so a read without a kind is impossible; the call
sites gate on the ledger first, and a spent ledger refuses the read and reports the
verdict as UNKNOWN instead of scanning anyway. *(Revision 6 corrects this
description: in v5 an unkinded read returned early and read the list uncharged, so
"impossible" was wrong until v6 made the kind a closed set.)* Every tick line prints
`scans=candN/12,shapeN/90,visN/12` and `stop()` prints all four counters with their
caps plus `candExhausted` / `shapeExhausted` / `visExhausted`.

`CANDIDATE_SCAN_BUDGET_EXHAUSTED` blocks a partial probe set from being read as a
container; `SHAPE_SCAN_BUDGET_EXHAUSTED` stops the guard and forces UNKNOWN;
`VIS_SCAN_BUDGET_EXHAUSTED` replaces the old `SCAN_BUDGET_EXHAUSTED`. The 128-read
per-tick budget, the 256-child list cap and the read-only promise are unchanged, and
`SCAN_TOTAL_MAX` no longer exists.

## History — proto.17 P0 revision 4

v4 closed the three gaps the v3 review named, without touching the probe, the
flakes or the host. A child list is read only when its length is a finite,
non-negative integer within a 256-child cap, and every proxied index read is
charged to the tick's 128-call budget before it happens; an oversized or
malformed list stops the window instead of being truncated into a verdict. The
cached visibility child is now guarded by the container's whole member list
(`SHAPE_BREAK` on a gained, lost or reordered member), so a child that is still
attached is never mistaken for an unchanged structure. Retries are bound to one
structure era (at most 3 scans) and to an absolute ledger (at most 12 scans per
window) that no invalidation, re-resolution or transition refills. *(Revision 5
corrects this description: the v4 counter only covered the visibility path, so it
was not a bound on all container scans. See the revision 5 section.)*

## History — proto.16 diagnostic build

proto.16 added the Probe 2 v6 read-only sibling-order sampler (30 samples, 2 s,
`SAMPLE-ERROR` semantics). The probe and its log lines are untouched here; both
samplers run side by side and must not be read as one transaction.

## History — proto.15 recovery build

proto.15 restored the exact JavaScript snowfall payload from the device-verified
proto.13 package: no host-selection, sibling-order, six-flake, keyframe, tint,
alpha, lifecycle or watcher behavior changed. The proto.15 branch stays untouched
at `2d2b01a` and remains the rollback point if this diagnostic build misbehaves.

## Out of scope for this branch

P1 (dry-run planning) and P2 (the actual `insertSubview:atIndex:` repair) are
**not** implemented. P2 stays frozen: the jinsb `every()` callback thread is
unproven, and one pump round can time out, so six inserts cannot be assumed to
land in a single main-thread transaction.
