import assert from 'node:assert/strict';
import test from 'node:test';
import { AVATAR_ROTATION_MS, pickNextAvatar } from './avatarRotation.js';

test('the avatar changes every half an hour', () => {
  assert.equal(AVATAR_ROTATION_MS, 1_800_000);
});

test('never the avatar already on stage, and every other one can come up', () => {
  const ids = ['a', 'b', 'c'];
  const picked = [0, 0.49, 0.5, 0.999].map((n) => pickNextAvatar(ids, 'b', () => n));
  assert.deepEqual(picked, ['a', 'a', 'c', 'c']);
});

test('with one avatar or none there is nothing to change to', () => {
  assert.equal(pickNextAvatar([], null), null);
  assert.equal(pickNextAvatar(['a'], 'a'), null);
  assert.equal(pickNextAvatar(['a'], null), null);
});
