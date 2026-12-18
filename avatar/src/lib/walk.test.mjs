import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CALL_SILENCE_RELEASE_MS,
  WALK_TURN_RADIANS,
  approachAngle,
  pageWantsHold,
  pointerOverFigure,
  walkForward,
  walkPixelsPerSecond,
  wrapAngle,
} from './walk.js';

test('approachAngle turns the short way and stops on target', () => {
  assert.equal(approachAngle(0, 1, 0.25), 0.25);
  assert.equal(approachAngle(0.9, 1, 0.25), 1);
  const next = approachAngle(3, -3, 0.1);
  assert.ok(next > 3, `went ${next}`);
  assert.ok(Math.abs(wrapAngle(2 * Math.PI + 0.5) - 0.5) < 1e-9);
});

test('walkForward faces the screen side it walks to, partly toward the camera', () => {
  const right = walkForward({ x: 1, z: 0 }, { x: 0, z: 5 }, 1);
  const left = walkForward({ x: 1, z: 0 }, { x: 0, z: 5 }, -1);
  assert.ok(right.x > 0.9 && right.z > 0.2, JSON.stringify(right));
  assert.ok(left.x < -0.9 && left.z > 0.2, JSON.stringify(left));
});

test('walkPixelsPerSecond scales with avatar size and zoom', () => {
  const v = walkPixelsPerSecond(0.741, 0.9, 300);
  assert.ok(Math.abs(v - 0.741 * 0.9 * 300 * Math.sin(WALK_TURN_RADIANS)) < 1e-9);
  assert.equal(walkPixelsPerSecond(0, 0.9, 300), 0);
});

test('pointerOverFigure: a box around the figure, lower when seated', () => {
  const figure = { x: 500, floor: 600, pxPerMeter: 300, drop: 0 };
  assert.equal(pointerOverFigure(null, figure), false);
  assert.equal(pointerOverFigure({ x: 520, y: 400 }, figure), true);
  assert.equal(pointerOverFigure({ x: 700, y: 400 }, figure), false);
  assert.equal(pointerOverFigure({ x: 500, y: 50 }, figure), false, 'above the head');
  assert.equal(pointerOverFigure({ x: 500, y: 640 }, { ...figure, drop: 100 }), true, 'legs over the taskbar');
});

test('pageWantsHold: menus, gestures, a call until silence', () => {
  const base = { menusOpen: false, overlayPlaying: false, now: 100000, lastTalkAt: -Infinity, callStartedAt: null };
  assert.equal(pageWantsHold(base), false);
  assert.equal(pageWantsHold({ ...base, menusOpen: true }), true);
  assert.equal(pageWantsHold({ ...base, overlayPlaying: true }), true);
  assert.equal(pageWantsHold({ ...base, callStartedAt: base.now - 1000 }), true);
  assert.equal(pageWantsHold({ ...base, callStartedAt: base.now - CALL_SILENCE_RELEASE_MS - 10 }), false);
});
