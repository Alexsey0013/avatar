/** Base Electron window size at ×1 (must match electron/main.cjs). */
export const DESKTOP_WINDOW_BASE = {
  width: 420,
  height: 560,
};

/** Window size range for the slider (Settings → Camera); must match electron/main.cjs. */
export const WINDOW_SCALE_MIN = 0.5;
export const WINDOW_SCALE_MAX = 3;
export const WINDOW_SCALE_STEP = 0.1;

/** @typedef {number} WindowScaleFactor */

/** Quick presets in the glass bar's Window size menu. */
/** @type {{ factor: WindowScaleFactor, label: string }[]} */
export const windowScalePresets = [
  { factor: 0.5, label: '×0.5' },
  { factor: 1, label: '×1' },
  { factor: 2, label: '×2' },
];

export const defaultWindowScale = 1;

/**
 * Clamp to 0.5–3 and round to 0.1. Older settings only ever held 0.5, 1 or 2,
 * which stay as they were.
 * @param {unknown} factor
 */
export function normalizeWindowScale(factor) {
  const value = Number(factor);
  if (!Number.isFinite(value)) return defaultWindowScale;
  const clamped = Math.min(WINDOW_SCALE_MAX, Math.max(WINDOW_SCALE_MIN, value));
  return Math.round(clamped / WINDOW_SCALE_STEP) / (1 / WINDOW_SCALE_STEP);
}

/**
 * How the scale is split between page zoom and layout size. Below ×1 the
 * whole page shrinks (the settings drawer would not fit otherwise); above ×1
 * only the stage and the avatar grow, and the glass bar, menus and panels
 * keep their normal size. zoom × stage = scale.
 * @param {number} factor
 */
export function splitWindowScale(factor) {
  const scale = normalizeWindowScale(factor);
  return { zoom: Math.min(scale, 1), stage: Math.max(scale, 1) };
}

/** @param {number} factor */
export function formatWindowScale(factor) {
  return `×${normalizeWindowScale(factor).toFixed(1)}`;
}

/** @param {WindowScaleFactor} factor */
export function getScaledWindowSize(factor) {
  return {
    width: Math.round(DESKTOP_WINDOW_BASE.width * factor),
    height: Math.round(DESKTOP_WINDOW_BASE.height * factor),
  };
}
