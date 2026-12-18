/**
 * Pure helpers for "Walk" mode. The main process turns the window into a
 * still strip along the bottom of a screen (electron/walkStrip.cjs); the page
 * moves the avatar inside it (src/hooks/useWalkMode.js, useWalkMotion.js) and
 * src/lib/walkBehavior.js decides what it does. No three.js here, so
 * `node --test` can load it.
 */

/** Height of the full-body view above the taskbar, metres: tall avatars fit. */
export const WALK_VIEW_HEIGHT = 2;

/**
 * How far the avatar turns from facing the user toward where it walks.
 * A full profile (90°) hides the face; a bit less keeps it readable.
 */
export const WALK_TURN_RADIANS = (70 * Math.PI) / 180;

/** Turning speed, radians per second. */
export const TURN_SPEED = 5;

/**
 * Sitting on the taskbar edge: how far to lower the avatar, in hips heights,
 * so the seat of the sitting clip lands on the edge (hips 0.54 m above the
 * ground in Sitting_Idle_Loop, pelvis ~0.08 m above the seat, hips height
 * 0.917 m).
 */
export const SEAT_DROP_HIPS = 0.5;

/** Half the width of the figure, metres: keeps it whole at the screen edges. */
export const FIGURE_HALF_WIDTH = 0.35;
/** Height of the figure for the mouse-over test, metres. */
export const FIGURE_HEIGHT = 1.75;

/** Keep standing still this long after the avatar stops talking. */
export const TALK_HOLD_MS = 6000;
/**
 * A call started from the avatar holds it until it ends there, or until
 * nothing was heard for this long (the call may have been ended in Claude).
 */
export const CALL_SILENCE_RELEASE_MS = 45000;

/** Wrap an angle to (-π, π]. */
export function wrapAngle(angle) {
  let a = angle % (2 * Math.PI);
  if (a <= -Math.PI) a += 2 * Math.PI;
  if (a > Math.PI) a -= 2 * Math.PI;
  return a;
}

/** Move `current` toward `target` by at most `maxStep`, the short way round. */
export function approachAngle(current, target, maxStep) {
  const diff = wrapAngle(target - current);
  if (Math.abs(diff) <= maxStep) return target;
  return current + Math.sign(diff) * maxStep;
}

/**
 * Direction to face while walking, on the ground plane: mostly toward the
 * screen side it walks to, partly toward the camera.
 * @param {{ x: number, z: number }} cameraRight camera's right vector (any length)
 * @param {{ x: number, z: number }} toCamera from the avatar to the camera (any length)
 * @param {1 | -1} dir 1 = right on the screen
 * @returns {{ x: number, z: number }} unit vector
 */
export function walkForward(cameraRight, toCamera, dir) {
  const r = normalize2(cameraRight);
  const c = normalize2(toCamera);
  const s = Math.sin(WALK_TURN_RADIANS);
  const k = Math.cos(WALK_TURN_RADIANS);
  return normalize2({ x: dir * r.x * s + c.x * k, z: dir * r.z * s + c.z * k });
}

function normalize2({ x, z }) {
  const length = Math.hypot(x, z);
  return length > 1e-9 ? { x: x / length, z: z / length } : { x: 0, z: 1 };
}

/**
 * Screen speed of a walk, CSS px per second, for feet that do not slide.
 * @param {number} groundSpeed clip's ground speed in hips heights per second
 * @param {number} hipsHeight avatar's hips height, metres
 * @param {number} pxPerMeter at the avatar's distance
 */
export function walkPixelsPerSecond(groundSpeed, hipsHeight, pxPerMeter) {
  // Turned 70° toward the walk: that share of the stride crosses the screen.
  return groundSpeed * hipsHeight * pxPerMeter * Math.sin(WALK_TURN_RADIANS);
}

/**
 * Is the pointer over the figure standing (or sitting) at x?
 * @param {{ x: number, y: number } | null} pointer CSS px in the window
 * @param {{ x: number, floor: number, pxPerMeter: number, drop: number }} figure drop: CSS px it sits lower
 */
export function pointerOverFigure(pointer, { x, floor, pxPerMeter, drop }) {
  if (!pointer) return false;
  const half = FIGURE_HALF_WIDTH * pxPerMeter;
  const top = floor + drop - FIGURE_HEIGHT * pxPerMeter;
  return Math.abs(pointer.x - x) <= half && pointer.y >= top && pointer.y <= floor + drop;
}

/**
 * Things only the page knows that should stop the walking.
 * @param {{ menusOpen: boolean, overlayPlaying: boolean, now: number, lastTalkAt: number, callStartedAt: number | null }} s
 */
export function pageWantsHold({ menusOpen, overlayPlaying, now, lastTalkAt, callStartedAt }) {
  if (menusOpen || overlayPlaying) return true;
  if (callStartedAt != null) {
    const lastSign = Math.max(callStartedAt, lastTalkAt);
    if (now - lastSign < CALL_SILENCE_RELEASE_MS) return true;
  }
  return false;
}
