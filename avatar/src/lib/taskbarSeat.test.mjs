import test from 'node:test';
import assert from 'node:assert/strict';
import { seatLift, taskbarLine } from './taskbarSeat.js';

test('taskbar line, also on a second screen and with page zoom', () => {
  assert.equal(taskbarLine({ availTop: 0, availHeight: 1032 }, { screenY: 32, outerHeight: 1000, innerHeight: 1000 }), 1000);
  assert.equal(taskbarLine({ availTop: 100, availHeight: 900 }, { screenY: 200, outerHeight: 400, innerHeight: 800 }), 1600);
});

const base = { line: 760, windowHeight: 950, lineY: -0.3, topY: 1.6, seatY: -0.57, hipsHeight: 0.92 };

test('the seat goes to the line, up or down', () => {
  assert.ok(Math.abs(seatLift(base) - 0.27) < 1e-9);
  assert.ok(seatLift({ ...base, lineY: -0.9 }) < 0);
});

test('no taskbar in the window, or no room for the head: no sitting', () => {
  assert.equal(seatLift({ ...base, line: 1100 }), null);
  assert.equal(seatLift({ ...base, line: -5 }), null);
  assert.equal(seatLift({ ...base, lineY: 1.2 }), null);
  assert.notEqual(seatLift({ ...base, line: 966 }), null);
});
