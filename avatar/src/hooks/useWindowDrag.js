import { useEffect, useRef } from 'react';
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

/** A press that moves less than this (screen px) is a click, not a drag. */
const CLICK_SLOP = 4;

/**
 * A single click waits this long for a second one; a double-click starts a
 * Claude call instead.
 */
export const SINGLE_CLICK_DELAY_MS = 300;

/** Clicks on the glass bar itself are its own, not the avatar's. */
const BAR_SELECTOR = '.avatar-glass-bar-wrap';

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
 * A press that does not move is a click: one click calls onSingleClick once
 * no second click followed, two start or end a Claude call.
 *
 * @param {import('react').RefObject<HTMLElement | null>} areaRef
 * @param {{ onSingleClick?: () => void }} [options]
 */
export function useWindowDrag(areaRef, { onSingleClick } = {}) {
  const singleClick = useRef(onSingleClick);
  singleClick.current = onSingleClick;

  useEffect(() => {
    const area = areaRef.current;
    const desktop = getDesktopApi();
    if (!area || !desktop?.dragWindow) return undefined;

    let pointerId = null;
    let frame = 0;
    let pressStart = null;
    let clickTimer = 0;

    function onPointerDown(event) {
      if (event.button !== 0 || pointerId !== null || isControl(event.target)) return;
      // No text selection or focus change from a drag.
      event.preventDefault();
      pressStart = { x: event.screenX, y: event.screenY, onBar: Boolean(event.target.closest?.(BAR_SELECTOR)) };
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

      const start = pressStart;
      pressStart = null;
      if (event.type !== 'pointerup' || !start || start.onBar) return;
      const moved = Math.abs(event.screenX - start.x) + Math.abs(event.screenY - start.y);
      if (moved > CLICK_SLOP) return;
      window.clearTimeout(clickTimer);
      clickTimer = window.setTimeout(() => {
        clickTimer = 0;
        singleClick.current?.();
      }, SINGLE_CLICK_DELAY_MS);
    }

    function onDoubleClick(event) {
      if (event.button !== 0 || isControl(event.target)) return;
      // Neither click of a double-click is a single click.
      window.clearTimeout(clickTimer);
      clickTimer = 0;
      if (event.target instanceof Element && event.target.closest(BAR_SELECTOR)) return;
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
      window.clearTimeout(clickTimer);
      area.classList.remove(DRAGGING_CLASS);
    };
  }, [areaRef]);
}
