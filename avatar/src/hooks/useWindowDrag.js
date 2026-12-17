import { useEffect } from 'react';
import { getDesktopApi } from '../lib/desktopMode';

/** Controls inside the avatar area that keep their own clicks. */
const CONTROL_SELECTOR = [
  'button',
  'input',
  'select',
  'textarea',
  'a',
  '[role="menu"]',
  '[role="listbox"]',
  '.avatar-command-menu',
  '.avatar-window-scale-menu',
  '.glass-drawer',
  '.panel-select-menu__list',
].join(', ');

const DRAGGING_CLASS = 'avatar-hover-area--dragging';

function isControl(target) {
  return target instanceof Element && Boolean(target.closest(CONTROL_SELECTOR));
}

/**
 * Drag the desktop window by the avatar, and start or end a Claude voice call
 * on double-click.
 *
 * This replaces a CSS drag region (`app-region: drag`): Windows handles a
 * drag region itself, so a double-click there never reaches the page or the
 * main process. The main process moves the window; this hook only says when
 * a drag starts, moves and ends.
 *
 * @param {import('react').RefObject<HTMLElement | null>} areaRef
 */
export function useWindowDrag(areaRef) {
  useEffect(() => {
    const area = areaRef.current;
    const desktop = getDesktopApi();
    if (!area || !desktop?.dragWindow) return undefined;

    let pointerId = null;
    let frame = 0;

    function onPointerDown(event) {
      if (event.button !== 0 || pointerId !== null || isControl(event.target)) return;
      // No text selection or focus change from a drag.
      event.preventDefault();
      pointerId = event.pointerId;
      area.setPointerCapture(pointerId);
      area.classList.add(DRAGGING_CLASS);
      desktop.dragWindow('start');
    }

    function onPointerMove(event) {
      if (event.pointerId !== pointerId || frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (pointerId !== null) desktop.dragWindow('move');
      });
    }

    function onPointerEnd(event) {
      if (event.pointerId !== pointerId) return;
      pointerId = null;
      window.cancelAnimationFrame(frame);
      frame = 0;
      area.classList.remove(DRAGGING_CLASS);
      desktop.dragWindow('end');
    }

    function onDoubleClick(event) {
      if (event.button !== 0 || isControl(event.target)) return;
      desktop.toggleClaudeCall?.();
    }

    area.addEventListener('pointerdown', onPointerDown);
    area.addEventListener('pointermove', onPointerMove);
    area.addEventListener('pointerup', onPointerEnd);
    area.addEventListener('pointercancel', onPointerEnd);
    area.addEventListener('lostpointercapture', onPointerEnd);
    area.addEventListener('dblclick', onDoubleClick);
    return () => {
      area.removeEventListener('pointerdown', onPointerDown);
      area.removeEventListener('pointermove', onPointerMove);
      area.removeEventListener('pointerup', onPointerEnd);
      area.removeEventListener('pointercancel', onPointerEnd);
      area.removeEventListener('lostpointercapture', onPointerEnd);
      area.removeEventListener('dblclick', onDoubleClick);
      window.cancelAnimationFrame(frame);
      area.classList.remove(DRAGGING_CLASS);
    };
  }, [areaRef]);
}
