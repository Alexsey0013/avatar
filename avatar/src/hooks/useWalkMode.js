import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getDesktopApi } from '../lib/desktopMode';
import { TALK_HOLD_MS, pageWantsHold } from '../lib/walk';
import { createWalkBehavior } from '../lib/walkBehavior';

const CHECK_MS = 500;
const REPORT_MS = 1000;

/**
 * @typedef {object} WalkState shared with the 3D frame loop (useWalkMotion,
 *   CameraController) through a ref, so nothing re-renders per frame.
 * @property {boolean} active
 * @property {{ width: number, height: number, floor: number } | null} strip CSS px; floor = taskbar top
 * @property {number} x avatar centre, CSS px from the strip's left
 * @property {{ fromX: number, dx: number } | null} drag
 * @property {{ x: number, y: number } | null} pointer
 * @property {boolean} held menus, a gesture, a call
 * @property {boolean} talking
 * @property {number} pxPerMeter set by the camera
 * @property {number} lastSeat 0 standing … 1 sitting on the taskbar edge
 * @property {boolean} seatShown sitting on the taskbar outside walk mode (Default sequence)
 * @property {ReturnType<typeof createWalkBehavior>} behavior
 * @property {(clipId: string) => void} onClip
 * @property {{ stage: HTMLElement, wrapper: HTMLElement, stageCenter0: number, stageDrop: number, shellLeft0: number, shellTop0: number } | null} layout
 */

/**
 * Page side of "Walk" mode. Main turns the window into a still strip along
 * the bottom of the screen (electron/walkStrip.cjs); the avatar walks inside
 * it (useWalkMotion), and the glass bar, menus and drawer follow it.
 *
 * @param {{ enabled: boolean, menusOpen: boolean, overlayPlaying: boolean, speaking: boolean,
 *   hoverAreaRef: React.RefObject<HTMLElement> }} options
 */
export function useWalkMode({ enabled, menusOpen, overlayPlaying, speaking, hoverAreaRef }) {
  const desktop = getDesktopApi();
  const active = Boolean(enabled && desktop?.setWalkEnabled);
  const [clipId, setClipId] = useState(null);
  const [stripReady, setStripReady] = useState(false);
  const lastTalkAt = useRef(-Infinity);
  const callStartedAt = useRef(null);

  /** @type {React.MutableRefObject<WalkState>} */
  const walkRef = useRef(null);
  if (!walkRef.current) {
    walkRef.current = {
      active: false,
      strip: null,
      x: 0,
      drag: null,
      pointer: null,
      held: false,
      talking: false,
      pxPerMeter: 0,
      lastSeat: 0,
      seatShown: false,
      behavior: createWalkBehavior(),
      onClip: () => {},
      layout: null,
    };
  }
  walkRef.current.onClip = setClipId;

  // Lay the page out for the strip: the canvas covers the whole window and
  // the stage (bar, menus, drawer) moves along with the avatar.
  const measure = useCallback(() => {
    const walk = walkRef.current;
    const hover = hoverAreaRef.current;
    const stage = hover?.closest('.avatar-stage');
    const shell = hover?.querySelector('.avatar-stage-shell');
    const wrapper = hover?.querySelector('.avatar-stage-canvas');
    if (!walk.strip || !stage || !shell || !wrapper) return;
    stage.style.transform = '';
    wrapper.style.transform = '';
    const stageRect = stage.getBoundingClientRect();
    const shellRect = shell.getBoundingClientRect();
    Object.assign(wrapper.style, {
      left: '0px',
      top: '0px',
      bottom: 'auto',
      width: `${window.innerWidth}px`,
      height: `${window.innerHeight}px`,
    });
    walk.layout = {
      stage,
      wrapper,
      stageCenter0: stageRect.left + stageRect.width / 2,
      // The glass bar sits under the feet, on the taskbar band.
      stageDrop: Math.max(0, window.innerHeight - stageRect.bottom),
      shellLeft0: shellRect.left,
      shellTop0: shellRect.top,
    };
  }, [hoverAreaRef]);

  useEffect(() => {
    if (!active) return undefined;
    const walk = walkRef.current;
    walk.behavior.reset();
    walk.active = true;
    // Read-only handle for checking it by hand (devtools): __avatarWalk.behavior.startActivity('sit').
    window.__avatarWalk = walk;
    document.documentElement.classList.add('vox-walking');

    const offStrip = desktop.onWalkStrip?.((strip) => {
      walk.strip = { width: strip.width, height: strip.height, floor: strip.floor };
      walk.x = strip.avatarX;
      walk.drag = null;
      setStripReady(true);
      // The window has just been resized: lay out once it has.
      requestAnimationFrame(() => requestAnimationFrame(measure));
    });
    const offDrag = desktop.onWalkDrag?.((drag) => {
      if (drag.phase === 'move') {
        walk.drag ??= { fromX: walk.x, dx: 0 };
        walk.drag.dx = drag.dx;
      } else {
        walk.x = (walk.drag?.fromX ?? walk.x) + drag.dx;
        walk.drag = null;
      }
    });
    const onResize = () => measure();
    const onMove = (event) => {
      walk.pointer = { x: event.clientX, y: event.clientY };
    };
    const onOut = (event) => {
      if (!event.relatedTarget) walk.pointer = null;
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseout', onOut);
    const report = window.setInterval(() => desktop.setWalkAvatarX?.(walk.x), REPORT_MS);
    desktop.setWalkEnabled(true);

    return () => {
      desktop.setWalkAvatarX?.(walk.x);
      desktop.setWalkEnabled(false);
      offStrip?.();
      offDrag?.();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseout', onOut);
      window.clearInterval(report);
      const { layout } = walk;
      if (layout) {
        layout.stage.style.transform = '';
        for (const prop of ['left', 'top', 'bottom', 'width', 'height', 'transform']) layout.wrapper.style[prop] = '';
      }
      Object.assign(walk, { active: false, strip: null, layout: null, drag: null, pointer: null });
      document.documentElement.classList.remove('vox-walking');
      delete window.__avatarWalk;
      setStripReady(false);
      setClipId(null);
    };
  }, [active, desktop, measure]);

  useEffect(() => {
    if (!active || !desktop.onClaudeCallResult) return undefined;
    return desktop.onClaudeCallResult((result) => {
      if (!result?.ok) return;
      if (result.action === 'start') callStartedAt.current = Date.now();
      if (result.action === 'end') callStartedAt.current = null;
    });
  }, [active, desktop]);

  const inputs = useRef({ menusOpen, overlayPlaying, speaking });
  inputs.current = { menusOpen, overlayPlaying, speaking };
  const check = useCallback(() => {
    const walk = walkRef.current;
    const now = Date.now();
    const { speaking: talkingNow, ...holds } = inputs.current;
    if (talkingNow) lastTalkAt.current = now;
    walk.talking = now - lastTalkAt.current < TALK_HOLD_MS;
    walk.held = pageWantsHold({ ...holds, now, lastTalkAt: lastTalkAt.current, callStartedAt: callStartedAt.current });
  }, []);

  useEffect(() => {
    if (active) check();
  }, [active, check, menusOpen, overlayPlaying, speaking]);

  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setInterval(check, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [active, check]);

  const running = active && stripReady;
  return useMemo(() => ({ walkRef, running, clipId: running ? clipId : null }), [running, clipId]);
}
