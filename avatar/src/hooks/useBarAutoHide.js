import { useEffect, useRef } from 'react';

/** The glass bar hides itself after this long without mouse activity. */
export const BAR_AUTO_HIDE_MS = 10000;

/**
 * Hide the glass bar after BAR_AUTO_HIDE_MS with no mouse movement or press
 * over the window. Off while a menu or panel is open (enabled = false).
 *
 * @param {{ enabled: boolean, hide: () => void }} options
 */
export function useBarAutoHide({ enabled, hide }) {
  const hideRef = useRef(hide);
  hideRef.current = hide;

  useEffect(() => {
    if (!enabled) return undefined;
    let timer = 0;
    function restart() {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => hideRef.current(), BAR_AUTO_HIDE_MS);
    }
    restart();
    window.addEventListener('mousemove', restart);
    window.addEventListener('pointerdown', restart);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousemove', restart);
      window.removeEventListener('pointerdown', restart);
    };
  }, [enabled]);
}
