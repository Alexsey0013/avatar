const test = require('node:test');
const assert = require('node:assert/strict');
const { createWalkStrip, stripFor } = require('./walkStrip.cjs');

// Two screens side by side; the main one has a 48 px taskbar at the bottom.
const MAIN = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1032 } };
const SIDE = { id: 2, bounds: { x: 1920, y: 0, width: 1280, height: 1024 }, workArea: { x: 1920, y: 0, width: 1280, height: 984 } };

function setup(start = { x: 700, y: 300, width: 420, height: 560 }) {
  const sent = [];
  const win = {
    bounds: { ...start },
    isDestroyed: () => false,
    getBounds() {
      return { ...this.bounds };
    },
    setBounds(b) {
      this.bounds = { ...b };
    },
  };
  const onScreen = (p) => (p.x >= SIDE.bounds.x ? SIDE : MAIN);
  const strip = createWalkStrip({
    getWindow: () => win,
    screen: {
      getDisplayMatching: (r) => onScreen({ x: r.x + r.width / 2 }),
      getDisplayNearestPoint: onScreen,
    },
    send: (channel, payload) => sent.push({ channel, ...payload }),
  });
  return { strip, win, sent };
}

test('stripFor spans the work area and reaches over the taskbar', () => {
  const { bounds, floor } = stripFor(MAIN, 560);
  assert.deepEqual(bounds, { x: 0, y: 1080 - 608, width: 1920, height: 608 });
  assert.equal(floor, 560, 'feet on the taskbar top edge');
});

test('turning on makes a strip and keeps the avatar where the window was', () => {
  const { strip, win, sent } = setup();
  strip.setEnabled(true);
  assert.equal(strip.isActive(), true);
  assert.equal(win.bounds.width, 1920);
  const last = sent.at(-1);
  assert.equal(last.channel, 'walk:strip');
  assert.equal(last.avatarX, 700 + 210);
  assert.equal(last.floor, 560);
});

test('turning off puts a normal window back above the taskbar under the avatar', () => {
  const { strip, win } = setup();
  strip.setEnabled(true);
  strip.setAvatarX(1500);
  strip.setEnabled(false);
  assert.deepEqual(win.bounds, { x: 1290, y: 1032 - 560, width: 420, height: 560 });
  assert.equal(strip.getNormalBounds(), null);
});

test('saved place in walk mode is the normal window, not the strip', () => {
  const { strip } = setup();
  strip.setEnabled(true);
  assert.deepEqual(strip.getNormalBounds(), { x: 700, y: 300, width: 420, height: 560 });
});

test('a drag sends the distance; a drop on the other screen moves the strip there', () => {
  const { strip, win, sent } = setup();
  strip.setEnabled(true);
  strip.drag('start', { x: 900, y: 900 });
  strip.drag('move', { x: 950, y: 800 });
  assert.deepEqual(sent.at(-1), { channel: 'walk:drag', phase: 'move', dx: 50 });
  strip.drag('end', { x: 2400, y: 500 });
  assert.equal(win.bounds.x, 1920);
  assert.equal(win.bounds.width, 1280);
  assert.equal(sent.at(-1).channel, 'walk:strip');
  assert.equal(sent.at(-1).avatarX, 2400 - 1920);
});

test('a new window scale changes the strip height and the size it returns to', () => {
  const { strip, win } = setup();
  strip.setEnabled(true);
  strip.setNormalSize({ width: 546, height: 728 });
  assert.equal(win.bounds.height, 728 + 48);
  strip.setEnabled(false);
  assert.equal(win.bounds.width, 546);
  assert.equal(win.bounds.height, 728);
});
