# SnowTweak 1.0.0

Home Screen snowfall for Jinsb. Flakes are white, non-interactive, and drawn behind the icons and the dock.

## Add this source in Jinsb

```
https://raw.githubusercontent.com/asuka1-1/snowtweak-jinsb-source/main/repo.json
```

Refresh the source after this update. Do not use the GitHub `blob/` page as the source address.

## What it does

- Finds the visible key-window `SBRootFolderView`.
- Inserts snowflakes below the icon lists and the dock. If that order cannot be proved, it attaches nothing.
- Each flake is a `UIImageView` of the `snowflake` SF Symbol with one looping `CAKeyframeAnimation`.
- Density (6–18), fall speed, and opacity are the package settings. A change rebuilds the flakes after a short pause.
- Turning the tweak off removes the flakes. There are no hooks and no touch handling.

## What it does not do

- Lock Screen, Control Center, notifications, and apps are out of scope.
- It is not a `CAEmitterLayer` blizzard. Earlier emitter experiments were not finished.
- This 1.0.0 package has not been installed on a phone by the build that published it. The host gate comes from the proto.13 path, which the repo recorded as the last device-verified snowfall. The flake count and the settings are new.

## Files

- `source/tweaks/SnowTweak/tweak.js` is the script.
- `source/tweaks/SnowTweak/package.json` is the metadata.
- `packages/com.snowtweak.jinsb.snow-1.0.0.json` is the file Jinsb downloads.
- `repo.json` records the SHA-256 of that file's exact bytes.

Older alpha packages were removed from this branch so the source lists one tweak.
