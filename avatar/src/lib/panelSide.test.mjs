import assert from 'node:assert/strict';
import { test } from 'node:test';
import { panelSideFor } from './panelSide.js';

test('panels open toward the middle of the screen the avatar is on', () => {
  const main = { left: 0, width: 1920 };
  assert.equal(panelSideFor(1700, main), 'left');
  assert.equal(panelSideFor(200, main), 'right');
  assert.equal(panelSideFor(960, main), 'right');

  // A second screen to the right, and one to the left of the main one.
  assert.equal(panelSideFor(2100, { left: 1920, width: 1920 }), 'right');
  assert.equal(panelSideFor(3700, { left: 1920, width: 1920 }), 'left');
  assert.equal(panelSideFor(-200, { left: -1920, width: 1920 }), 'left');
});
