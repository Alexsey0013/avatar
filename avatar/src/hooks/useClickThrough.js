import { useEffect, useRef } from 'react';
import { getDesktopApi } from '../lib/desktopMode';
import { isInterfaceElement, sampleCanvasAlpha, shouldCaptureMouse } from '../lib/clickThrough';

/** At most ~30 checks a second. */
const CHECK_INTERVAL_MS = 33;

/**
 * Let the mouse through the transparent parts of the desktop window.
 *
 * The main process makes the window ignore the mouse but still forward its
 * moves here (setIgnoreMouseEvents with forward). On each move this checks
 * what is under the cursor — interface, a visible background, or a figure
 * pixel on the canvas — and asks the main process to take the mouse back
 * only there.
 *
 * @param {{ enabled: boolean, forceCapture: boolean, backgroundVisible: boolean }} options
 *   enabled: overlay mode on the desktop; forceCapture: a menu or panel is
 *   open; backgroundVisible: an environment image is drawn behind the avatar
 */
export function useClickThrough({ enabled, forceCapture, backgroundVisible }) {
  const state = useRef({ forceCapture, backgroundVisible });
  state.current = { forceCapture, backgroundVisible };
  /** What the main process was last told: true = mouse goes through. */
  const passThrough = useRef(false);

  useEffect(() => {
    const desktop = getDesktopApi();
    if (!desktop?.setClickThrough) return undefined;
    if (!enabled) {
      passThrough.current = false;
      desktop.setClickThrough(false);
      return undefined;
    }

    let timer = 0;
    let lastPoint = null;
    const buffer = new Uint8Array((2 * 3 + 1) ** 2 * 4);

    function apply(next) {
      if (next === passThrough.current) return;
      passThrough.current = next;
      desktop.setClickThrough(next);
    }

    function check() {
      timer = 0;
      if (!lastPoint) return;
      const { x, y } = lastPoint;
      const dragging = Boolean(document.querySelector('.avatar-hover-area--dragging'));
      const element = document.elementFromPoint(x, y);
      const holo = state.current.backgroundVisible ? document.querySelector('.avatar-holo-field') : null;
      const holoRect = holo?.getBoundingClientRect();
      const overBackground = Boolean(
        holoRect && x >= holoRect.left && x <= holoRect.right && y >= holoRect.top && y <= holoRect.bottom,
      );
      const canvas = document.querySelector('.avatar-canvas canvas');
      const capture = shouldCaptureMouse({
        forceCapture: state.current.forceCapture || dragging,
        overInterface: isInterfaceElement(element),
        overBackground,
        figureAlpha: canvas instanceof HTMLCanvasElement ? sampleCanvasAlpha(canvas, x, y, buffer) : 0,
      });
      apply(!capture);
    }

    function onMove(event) {
      lastPoint = { x: event.clientX, y: event.clientY };
      if (!timer) timer = window.setTimeout(check, CHECK_INTERVAL_MS);
    }

    window.addEventListener('mousemove', onMove);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.clearTimeout(timer);
      passThrough.current = false;
      desktop.setClickThrough(false);
    };
  }, [enabled]);

  // An open menu or panel takes the whole window at once, without waiting
  // for the mouse to move.
  useEffect(() => {
    if (!enabled || !forceCapture) return;
    passThrough.current = false;
    getDesktopApi()?.setClickThrough?.(false);
  }, [enabled, forceCapture]);
}
