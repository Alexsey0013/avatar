import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FIGURE_ALPHA, shouldCaptureMouse } from './clickThrough.js';

const empty = { forceCapture: false, overInterface: false, overBackground: false, figureAlpha: 0 };

describe('shouldCaptureMouse', () => {
  it('lets the mouse through empty, transparent space', () => {
    assert.equal(shouldCaptureMouse(empty), false);
    assert.equal(shouldCaptureMouse({ ...empty, figureAlpha: FIGURE_ALPHA }), false);
  });

  it('takes the mouse over the figure', () => {
    assert.equal(shouldCaptureMouse({ ...empty, figureAlpha: 200 }), true);
  });

  it('takes the mouse over the interface and a visible background', () => {
    assert.equal(shouldCaptureMouse({ ...empty, overInterface: true }), true);
    assert.equal(shouldCaptureMouse({ ...empty, overBackground: true }), true);
  });

  it('takes the whole window while a menu or panel is open, or during a drag', () => {
    assert.equal(shouldCaptureMouse({ ...empty, forceCapture: true }), true);
  });
});
