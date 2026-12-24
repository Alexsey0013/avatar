/**
 * Which side of the avatar its panels and tooltips open on: toward the middle
 * of the screen, so an avatar standing at the right edge gets them on its
 * left instead of squeezed against (or past) the edge.
 *
 * @param {number} centerX The avatar's centre, same units as the screen.
 * @param {{ left: number, width: number }} screen The screen it is on.
 * @returns {'left' | 'right'}
 */
export function panelSideFor(centerX, { left, width }) {
  return centerX > left + width / 2 ? 'left' : 'right';
}

/**
 * Browser half of it: where `element` is on the screen right now. The page may
 * be zoomed (window sizes below ×1), window.screenX never is.
 *
 * @param {Element | null} element
 * @returns {'left' | 'right'}
 */
export function panelSideOf(element) {
  if (!element) return 'right';
  const rect = element.getBoundingClientRect();
  const zoom = window.outerWidth / window.innerWidth || 1;
  return panelSideFor(window.screenX + (rect.left + rect.width / 2) * zoom, {
    left: window.screen.availLeft ?? 0,
    width: window.screen.availWidth,
  });
}
