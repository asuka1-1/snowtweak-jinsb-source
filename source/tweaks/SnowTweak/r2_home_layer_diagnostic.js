// SnowTweak R2 — read-only home-screen layer diagnostic.
// No CALayer/UIView creation, mutation, animation, or attachment occurs.
// Runs only after an explicit OFF -> ON toggle.

function r2dLog(s) { try { log("[SnowTweak][R2D] " + s); } catch (_) {} }
function r2dSafe(obj, method, fallback) {
  try {
    if (obj && typeof obj[method] === "function") return obj[method]();
  } catch (_) {}
  return fallback;
}
function r2dClass(obj) {
  try { return obj ? String(obj.class()) : "nil"; } catch (_) { return "unknown"; }
}
function r2dDescribeView(view, label) {
  const frame = r2dSafe(view, "frame", "?");
  const bounds = r2dSafe(view, "bounds", "?");
  const hidden = r2dSafe(view, "isHidden", "?");
  const alpha = r2dSafe(view, "alpha", "?");
  const layer = r2dSafe(view, "layer", null);
  r2dLog(label + " class=" + r2dClass(view) + " frame=" + String(frame)
    + " bounds=" + String(bounds) + " hidden=" + String(hidden)
    + " alpha=" + String(alpha) + " layer=" + r2dClass(layer));
}
function r2dDescribeLayer(layer, label) {
  const name = r2dSafe(layer, "name", null);
  const z = r2dSafe(layer, "zPosition", "?");
  const hidden = r2dSafe(layer, "isHidden", "?");
  const opacity = r2dSafe(layer, "opacity", "?");
  const frame = r2dSafe(layer, "frame", "?");
  const delegate = r2dSafe(layer, "delegate", null);
  r2dLog(label + " class=" + r2dClass(layer) + " name=" + String(name)
    + " z=" + String(z) + " hidden=" + String(hidden)
    + " opacity=" + String(opacity) + " frame=" + String(frame)
    + " delegate=" + r2dClass(delegate));
}
function r2dDump() {
  try {
    const roots = views("SBRootFolderView") || [];
    r2dLog("BEGIN roots=" + roots.length);
    for (let i = 0; i < roots.length; i++) {
      const root = roots[i];
      r2dDescribeView(root, "ROOT[" + i + "]");
      let current = root;
      for (let depth = 0; depth < 8 && current; depth++) {
        r2dDescribeView(current, "VIEW_UP[" + i + "][" + depth + "]");
        const layer = r2dSafe(current, "layer", null);
        if (layer) {
          r2dDescribeLayer(layer, "LAYER_UP[" + i + "][" + depth + "]");
          const parent = r2dSafe(layer, "superlayer", null);
          if (parent) {
            r2dDescribeLayer(parent, "PARENT_LAYER[" + i + "][" + depth + "]");
            const siblings = r2dSafe(parent, "sublayers", []) || [];
            r2dLog("PARENT_SIBLINGS[" + i + "][" + depth + "] count=" + siblings.length);
            for (let j = 0; j < Math.min(siblings.length, 24); j++) {
              r2dDescribeLayer(siblings[j], "SIBLING[" + i + "][" + depth + "][" + j + "]");
            }
          }
        }
        current = r2dSafe(current, "superview", null);
      }
    }
    r2dLog("END");
  } catch (e) {
    r2dLog("DIAGNOSTIC_ERROR " + String(e));
  }
}
r2dLog("loaded inert; waiting for explicit OFF -> ON toggle");
onSwitch(on => { if (on) r2dDump(); });
