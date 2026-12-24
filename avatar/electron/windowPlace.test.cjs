const test = require('node:test');
const assert = require('node:assert/strict');
const { isReachable, fitInside } = require('./windowPlace.cjs');

const main = { x: 0, y: 0, width: 1920, height: 1032 };
const second = { x: 1920, y: 0, width: 1280, height: 976 };
const size = { width: 714, height: 952 };

test('over the taskbar and across two screens the window may stay', () => {
  assert.ok(isReachable({ x: 1742, y: 214, ...size }, [main, second]));
  assert.ok(isReachable({ x: 1900, y: 214, ...size }, [main, second]));
});

test('its screen is gone, or only transparent margins are left: not reachable', () => {
  assert.equal(isReachable({ x: 2300, y: 214, ...size }, [main]), false);
  assert.equal(isReachable({ x: 100, y: 900, ...size }, [main]), false);
  assert.equal(isReachable({ x: -600, y: 0, ...size }, [main]), false);
  assert.equal(isReachable({ x: 0, y: 0, ...size }, []), false);
});

test('fitInside brings the whole window back', () => {
  assert.deepEqual(fitInside({ x: 2300, y: 214, ...size }, main), { x: 1206, y: 80, ...size });
  assert.deepEqual(fitInside({ x: -50, y: -50, width: 3000, height: 100 }, main), { x: 0, y: 0, width: 1920, height: 100 });
});
