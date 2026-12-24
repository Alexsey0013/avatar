/**
 * Where the avatar window may stay. The user can put it over the taskbar or
 * partly past a screen edge (most of it is transparent), so it is left there
 * as long as the figure in its middle can be seen and grabbed.
 *
 * Free of Electron imports so `node --test` can run it.
 *
 * @typedef {{ x: number, y: number, width: number, height: number }} Rect
 */

/** How much of the window's middle has to be on a screen, DIPs each way. */
const MIN_VISIBLE = 80;

const overlap = (a, aSize, b, bSize) => Math.min(a + aSize, b + bSize) - Math.max(a, b);

/**
 * Is enough of the window's middle (half its width and height) on one of the screens?
 * @param {Rect} rect
 * @param {Rect[]} workAreas
 */
function isReachable(rect, workAreas) {
  const middle = {
    x: rect.x + rect.width / 4,
    y: rect.y + rect.height / 4,
    width: rect.width / 2,
    height: rect.height / 2,
  };
  return workAreas.some(
    (area) =>
      overlap(middle.x, middle.width, area.x, area.width) >= MIN_VISIBLE &&
      overlap(middle.y, middle.height, area.y, area.height) >= MIN_VISIBLE,
  );
}

/** The whole window inside the work area. @param {Rect} rect @param {Rect} workArea @returns {Rect} */
function fitInside(rect, workArea) {
  const width = Math.min(rect.width, workArea.width);
  const height = Math.min(rect.height, workArea.height);
  const x = Math.min(Math.max(rect.x, workArea.x), workArea.x + workArea.width - width);
  const y = Math.min(Math.max(rect.y, workArea.y), workArea.y + workArea.height - height);
  return { x: Math.round(x), y: Math.round(y), width, height };
}

module.exports = { isReachable, fitInside };
