import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultAvatarVoice, normalizeAvatarVoice } from './avatarVoice.js';

test('a config without the section, or with nonsense in it, gets the defaults', () => {
  assert.deepEqual(normalizeAvatarVoice(undefined), createDefaultAvatarVoice());
  assert.deepEqual(normalizeAvatarVoice({ volume: 'loud' }), createDefaultAvatarVoice());
});

test('the switch and the volume survive, the volume within its limits', () => {
  assert.deepEqual(normalizeAvatarVoice({ enabled: false, volume: 0 }), { enabled: false, volume: 0 });
  assert.equal(normalizeAvatarVoice({ volume: 7 }).volume, 1);
  assert.equal(normalizeAvatarVoice({ volume: -1 }).volume, 0);
});
