/**
 * Sitting on the taskbar edge outside walk mode: the window stays where the
 * user put it, so the seat is wherever the taskbar's top crosses it.
 * Pure: numbers in, numbers out.
 */

/** The taskbar may start a little below the window (a corner snap leaves a gap), CSS px. */
const GAP = 24;
/** Seat to crown of a sitting figure, in hips heights: it has to fit under the picture's top. */
const SEATED_HEIGHT_HIPS = 1.1;

/**
 * Where the taskbar's top edge is in the window.
 * @param {{ availTop?: number, availHeight: number }} screen window.screen, DIPs
 * @param {{ screenY: number, outerHeight: number, innerHeight: number }} win
 * @returns {number} CSS px from the window's top (page zoom taken into account)
 */
export function taskbarLine(screen, win) {
  const dips = (screen.availTop ?? 0) + screen.availHeight - win.screenY;
  return (dips * win.innerHeight) / (win.outerHeight || win.innerHeight || 1);
}

/**
 * How far to raise (+) or lower (−) the avatar so that its seat is on the line.
 * @param {{ line: number, windowHeight: number, lineY: number, topY: number, seatY: number, hipsHeight: number }} s
 *   line, windowHeight: CSS px; the rest in metres at the avatar's distance:
 *   lineY the line, topY the top of the picture, seatY the seat of the sitting clip as it is
 * @returns {number | null} null: there is no taskbar here to sit on
 */
export function seatLift({ line, windowHeight, lineY, topY, seatY, hipsHeight }) {
  if (!Number.isFinite(lineY) || !Number.isFinite(topY)) return null;
  if (line <= 0 || line > windowHeight + GAP) return null;
  if (lineY + SEATED_HEIGHT_HIPS * hipsHeight > topY) return null;
  return lineY - seatY;
}
