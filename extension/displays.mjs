export function displayForWindow(window, displays) {
  const { left, top, width, height, state } = window;
  if (state === "minimized" || ![left, top, width, height].every(Number.isFinite)) {
    return undefined;
  }

  let best;
  let bestArea = 0;
  for (const display of displays) {
    if (display.activeState === "inactive" || display.isEnabled === false) continue;
    const bounds = display.bounds;
    const overlapWidth = Math.max(0,
      Math.min(left + width, bounds.left + bounds.width) - Math.max(left, bounds.left));
    const overlapHeight = Math.max(0,
      Math.min(top + height, bounds.top + bounds.height) - Math.max(top, bounds.top));
    const area = overlapWidth * overlapHeight;
    const winsTie = best && (Boolean(display.isPrimary) === Boolean(best.isPrimary)
      ? display.id < best.id
      : display.isPrimary);
    if (area > bestArea || (area > 0 && area === bestArea && winsTie)) {
      best = display;
      bestArea = area;
    }
  }
  return best;
}

export function zoomKey(displayId) {
  return `displayZoom:${displayId}`;
}

export function baselineForDisplay(display, settings) {
  const saved = settings[zoomKey(display.id)];
  if (Number.isFinite(saved) && saved >= 25 && saved <= 500) return saved / 100;
  // On the original test Mac, Chrome reports the E2726HS as display 2 with a blank name.
  const isDellHD = /\bE2726HS\b/i.test(display.name) || (!display.name && display.id === "2");
  return isDellHD ? 1.25 : 1;
}
