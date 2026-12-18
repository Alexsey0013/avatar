/**
 * "Walk" mode window: while it is on, the avatar window becomes a still strip
 * along the bottom of one screen and the avatar moves inside it (the page does
 * that). A window that moves many times a second made the mouse stutter on
 * that screen (Windows redraws it for a moving layered window); a strip that
 * stays put does not move at all.
 *
 * The strip spans the work area's width and reaches the bottom of the
 * display, so the part over the taskbar is there for sitting on its edge; the
 * page lets clicks through every empty pixel. `floor` is the taskbar's top
 * edge, where the feet stand.
 *
 * Free of Electron imports so `node --test` can run it.
 */

/**
 * @param {{ workArea: Rect, bounds: Rect }} display
 * @param {number} height the avatar window's normal height
 * @returns {{ bounds: Rect, floor: number }} floor: DIPs from the strip's top
 * @typedef {{ x: number, y: number, width: number, height: number }} Rect
 */
function stripFor(display, height) {
  const { workArea, bounds: screenBounds = workArea } = display;
  const workBottom = workArea.y + workArea.height;
  const screenBottom = Math.max(workBottom, screenBounds.y + screenBounds.height);
  const overhang = screenBottom - workBottom;
  const stripHeight = Math.min(Math.round(height + overhang), screenBottom - workArea.y);
  const y = screenBottom - stripHeight;
  return {
    bounds: { x: workArea.x, y, width: workArea.width, height: stripHeight },
    floor: workBottom - y,
  };
}

/**
 * @param {object} deps
 * @param {() => (import('electron').BrowserWindow | null)} deps.getWindow
 * @param {{ getDisplayMatching: Function, getDisplayNearestPoint: Function }} deps.screen
 * @param {(channel: string, payload: object) => void} deps.send payloads in DIPs
 * @param {(fn: () => void) => void} [deps.withoutMoveEvents] runs a setBounds that is not the user's move
 */
function createWalkStrip({ getWindow, screen, send, withoutMoveEvents = (fn) => fn() }) {
  /** Window bounds before the strip, to go back to (and to save). */
  let normal = null;
  let strip = null;
  /** Avatar's centre in screen DIPs, as the page last reported it. */
  let avatarX = null;
  let drag = null;

  function win() {
    const w = getWindow();
    return w && !w.isDestroyed() ? w : null;
  }

  function place(display, centerX) {
    const w = win();
    if (!w || !normal) return;
    strip = { ...stripFor(display, normal.height), display };
    const { bounds } = strip;
    avatarX = Math.min(Math.max(centerX, bounds.x), bounds.x + bounds.width);
    withoutMoveEvents(() => w.setBounds(bounds));
    send('walk:strip', {
      width: bounds.width,
      height: bounds.height,
      floor: strip.floor,
      avatarX: avatarX - bounds.x,
    });
  }

  return {
    isActive: () => strip != null,

    setEnabled(enabled) {
      const w = win();
      if (!w) return;
      if (enabled && !strip) {
        normal = w.getBounds();
        place(screen.getDisplayMatching(normal), normal.x + normal.width / 2);
      } else if (!enabled && strip) {
        const { workArea } = strip.display;
        const centerX = avatarX ?? strip.bounds.x + strip.bounds.width / 2;
        const x = Math.round(centerX - normal.width / 2);
        const back = {
          width: normal.width,
          height: normal.height,
          x: Math.min(Math.max(x, workArea.x), workArea.x + workArea.width - normal.width),
          y: workArea.y + workArea.height - normal.height,
        };
        strip = null;
        drag = null;
        withoutMoveEvents(() => w.setBounds(back));
        normal = back;
      }
    },

    /** The page reports where the avatar is, in DIPs from the strip's left. */
    setAvatarX(offset) {
      if (strip && Number.isFinite(offset)) avatarX = strip.bounds.x + offset;
    },

    /** Window scale changed: same strip, new height. */
    setNormalSize(size) {
      if (!normal) return;
      normal = { ...normal, ...size };
      if (strip) place(strip.display, avatarX ?? strip.bounds.x + strip.bounds.width / 2);
    },

    /** Screens changed (plugged, unplugged, taskbar moved): fit again. */
    refit() {
      if (!strip) return;
      const point = { x: Math.round(avatarX ?? strip.bounds.x), y: strip.bounds.y + strip.floor - 1 };
      place(screen.getDisplayNearestPoint(point), point.x);
    },

    /** What to save as the window's place: the normal window, not the strip. */
    getNormalBounds: () => (strip ? normal : null),

    /** A drag on the avatar moves it along the strip, or to another screen. */
    drag(phase, cursor) {
      if (!strip) return;
      if (phase === 'start') {
        drag = { x: cursor.x };
        return;
      }
      if (!drag) return;
      const dx = cursor.x - drag.x;
      if (phase === 'move') {
        send('walk:drag', { phase: 'move', dx });
        return;
      }
      drag = null;
      const target = screen.getDisplayNearestPoint(cursor);
      if (target.id !== strip.display.id) {
        place(target, cursor.x);
      } else {
        send('walk:drag', { phase: 'end', dx });
      }
    },
  };
}

module.exports = { createWalkStrip, stripFor };
