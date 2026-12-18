/**
 * Which parts of the transparent desktop window take the mouse.
 *
 * The window is a rectangle, but only the avatar's figure and the interface
 * (glass bar, menus, panels) are visible. Everywhere else the mouse should go
 * to the app underneath, so a large avatar window does not block it.
 */

/** Page layers that are only containers; under them, look at the pixels. */
const PASSIVE_SELECTOR = [
  'html',
  'body',
  '#root',
  '.avatar-stage',
  '.avatar-hover-area',
  '.avatar-stage-shell',
  '.avatar-stage-canvas',
  '.avatar-canvas',
  '.avatar-canvas canvas',
  '.avatar-canvas canvas *',
  '.avatar-holo-field',
  '.avatar-glass-bar-wrap',
].join(', ');

/** Alpha (0–255) above which a canvas pixel counts as the figure. */
export const FIGURE_ALPHA = 24;

/** Pixels around the cursor that are checked, so edges do not flicker. */
export const SAMPLE_RADIUS = 3;

/**
 * @param {Element | null} element the topmost element under the cursor
 * @returns {boolean} true for interface, false for a passive layer or nothing
 */
export function isInterfaceElement(element) {
  if (!element) return false;
  return !element.matches(PASSIVE_SELECTOR);
}

/**
 * @param {{ forceCapture: boolean, overInterface: boolean, overBackground: boolean, figureAlpha: number }} state
 * @returns {boolean} true when the window should take the mouse
 */
export function shouldCaptureMouse({ forceCapture, overInterface, overBackground, figureAlpha }) {
  if (forceCapture) return true;
  if (overInterface || overBackground) return true;
  return figureAlpha > FIGURE_ALPHA;
}

/**
 * Highest alpha in a small square of the WebGL canvas around a page point.
 * Needs a context created with preserveDrawingBuffer, so the last frame can
 * be read at any time.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {number} clientX
 * @param {number} clientY
 * @param {Uint8Array} [buffer]
 * @returns {number} 0–255; 0 outside the canvas
 */
export function sampleCanvasAlpha(canvas, clientX, clientY, buffer) {
  const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
  if (!gl) return 0;
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return 0;
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const x = Math.round((clientX - rect.left) * scaleX);
  // WebGL counts rows from the bottom.
  const y = Math.round(canvas.height - (clientY - rect.top) * scaleY);
  const left = Math.max(0, x - SAMPLE_RADIUS);
  const bottom = Math.max(0, y - SAMPLE_RADIUS);
  const right = Math.min(canvas.width, x + SAMPLE_RADIUS + 1);
  const top = Math.min(canvas.height, y + SAMPLE_RADIUS + 1);
  const width = right - left;
  const height = top - bottom;
  if (width <= 0 || height <= 0) return 0;
  const size = width * height * 4;
  const pixels = buffer && buffer.length >= size ? buffer : new Uint8Array(size);
  gl.readPixels(left, bottom, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  let max = 0;
  for (let index = 3; index < size; index += 4) {
    if (pixels[index] > max) max = pixels[index];
  }
  return max;
}
