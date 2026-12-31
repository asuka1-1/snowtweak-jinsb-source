# SnowTweak for Jinsb — Alpha 0.1.0

This is a dedicated public Jinsb source for the experimental SnowTweak native Core Animation snowfall prototype.

## Add this source in Jinsb

```
https://raw.githubusercontent.com/asuka1-1/snowtweak-jinsb-source/main/repo.json
```

The repository root contains the generated `repo.json` index and its package JSON under `packages/`. The editable source is preserved under `source/`.

## Scope and limitations

- Alpha prototype; not a verified release.
- SpringBoard Home Screen / desktop only.
- No claim of Lock Screen, Control Center, notifications, or third-party app coverage.
- Uses Jinsb's JavaScript source interface and native Core Animation `CAEmitterLayer`; it does not load a standalone Theos `.dylib`.
- Runtime behavior, symbol rendering, window selection, and cleanup still require testing on the exact device and iOS build.
- The CALayer is non-interactive; source-level design does not intercept touches.
- If the SF Symbol or emitter API is unavailable, the script logs and does not attach an empty overlay.

## Package settings

- Snow density: 1–8 (default 4)
- Fall speed: 0.4–2 (default 1)
- Opacity: 0.2–1 (default 0.85)

## Reproducible source layout

- `source/source.json`
- `source/tweaks/SnowTweak/package.json`
- `source/tweaks/SnowTweak/tweak.js`

The package index SHA-256 is calculated over the exact UTF-8 bytes of `packages/com.snowtweak.jinsb.snow-0.1.0-alpha.1.json`.

## Device test checklist

1. Add the source and confirm the package appears.
2. Install and enable it on the Home Screen.
3. Confirm flakes render and icons remain touchable.
4. Change density, speed, and opacity.
5. Switch the tweak off and confirm the emitter disappears.
6. Exit Jinsb and verify its cleanup behavior.
7. Reopen or rotate SpringBoard and check that no duplicate emitter appears.

Do not treat source parsing or installation as proof of runtime compatibility.
