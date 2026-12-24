import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { appNameFromTitle, resolveWindowSourceId } from './windowSource.js';

const sources = [
  { id: 'screen:0:0', name: 'Entire Screen' },
  { id: 'window:200:0', name: 'Video edit plan - Claude' },
  { id: 'window:300:0', name: 'Claude - Google Chrome' },
];

describe('appNameFromTitle', () => {
  it('takes the part after the last " - "', () => {
    assert.equal(appNameFromTitle('Video edit plan - Claude'), 'claude');
    assert.equal(appNameFromTitle('a - b - Brave'), 'brave');
  });

  it('takes a long dash for a separator as well', () => {
    assert.equal(appNameFromTitle('Plan - part 2 — Claude'), 'claude');
    assert.equal(appNameFromTitle('Plan – Claude'), 'claude');
  });

  it('uses the whole title when there is no separator', () => {
    assert.equal(appNameFromTitle(' Claude '), 'claude');
    assert.equal(appNameFromTitle(null), '');
  });
});

describe('resolveWindowSourceId', () => {
  it('keeps the saved id while that window is still open', () => {
    assert.equal(resolveWindowSourceId(sources, 'window:300:0', 'Claude'), 'window:300:0');
  });

  it('finds the window by its full title after its id changed', () => {
    assert.equal(
      resolveWindowSourceId(sources, 'window:132538:0', 'Video edit plan - Claude'),
      'window:200:0',
    );
    assert.equal(
      resolveWindowSourceId(sources, null, '  video edit plan - claude '),
      'window:200:0',
    );
  });

  it('falls back to the same app when the document part of the title changed', () => {
    assert.equal(resolveWindowSourceId(sources, 'window:1:0', 'Old chat - Claude'), 'window:200:0');
    assert.equal(resolveWindowSourceId(sources, 'window:1:0', 'Claude'), 'window:200:0');
  });

  it('finds the app again whichever dash its titles use', () => {
    const now = [{ id: 'window:9:0', name: 'New chat — Claude' }];
    for (const saved of ['Old chat — Claude', 'Old chat - Claude', 'Claude']) {
      assert.equal(resolveWindowSourceId(now, 'window:1:0', saved), 'window:9:0');
    }
  });

  it('does not match a browser tab that only mentions the app', () => {
    assert.equal(resolveWindowSourceId(sources, null, 'Google'), null);
    assert.equal(
      resolveWindowSourceId([{ id: 'window:300:0', name: 'Claude - Google Chrome' }], null, 'Chat - Claude'),
      null,
    );
  });

  it('falls back to the saved id when nothing matches', () => {
    assert.equal(resolveWindowSourceId(sources, 'window:1:0', 'Discord'), 'window:1:0');
    assert.equal(resolveWindowSourceId([], 'window:1:0', null), 'window:1:0');
    assert.equal(resolveWindowSourceId(undefined, null, null), null);
  });
});
