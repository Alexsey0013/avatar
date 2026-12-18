import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatWindowScale, normalizeWindowScale, splitWindowScale } from './windowScale.js';

describe('normalizeWindowScale', () => {
  it('keeps the old presets', () => {
    assert.equal(normalizeWindowScale(0.5), 0.5);
    assert.equal(normalizeWindowScale(1), 1);
    assert.equal(normalizeWindowScale(2), 2);
  });

  it('clamps to 0.5–3 and rounds to 0.1', () => {
    assert.equal(normalizeWindowScale(1.26), 1.3);
    assert.equal(normalizeWindowScale(0.1), 0.5);
    assert.equal(normalizeWindowScale(9), 3);
    assert.equal(normalizeWindowScale(0.7000000001), 0.7);
  });

  it('falls back to ×1 for garbage', () => {
    assert.equal(normalizeWindowScale('big'), 1);
    assert.equal(normalizeWindowScale(undefined), 1);
    assert.equal(normalizeWindowScale(Number.NaN), 1);
  });
});

describe('splitWindowScale', () => {
  it('zooms the page below ×1 and grows only the stage above it', () => {
    assert.deepEqual(splitWindowScale(0.5), { zoom: 0.5, stage: 1 });
    assert.deepEqual(splitWindowScale(1), { zoom: 1, stage: 1 });
    assert.deepEqual(splitWindowScale(2.5), { zoom: 1, stage: 2.5 });
  });

  it('formats for the slider', () => {
    assert.equal(formatWindowScale(2), '×2.0');
  });
});
