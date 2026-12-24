import assert from 'node:assert/strict';
import test from 'node:test';
import { findPhrases, phraseGroup, phraseNameFromFile, pickPhrase } from './voicePhrases.js';

const names = ['ready-1', 'ready-2', 'waiting-avatar-1', 'waiting-avatar-2', 'waiting-1', 'hello'];

test('a file name becomes a phrase name', () => {
  assert.equal(phraseNameFromFile('Ready-1.MP3'), 'ready-1');
  assert.equal(phraseGroup('ready-12'), 'ready');
  assert.equal(phraseGroup('hello'), 'hello');
  assert.equal(phraseGroup('42'), '42');
});

test('a phrase is found exactly or with all its variants', () => {
  assert.deepEqual(findPhrases(names, 'ready-2'), ['ready-2']);
  assert.deepEqual(findPhrases(names, ' Ready '), ['ready-1', 'ready-2']);
  assert.deepEqual(findPhrases(names, 'waiting'), ['waiting-1'], 'a longer name is another phrase');
  assert.deepEqual(findPhrases(names, 'waiting-avatar'), ['waiting-avatar-1', 'waiting-avatar-2']);
  assert.deepEqual(findPhrases(names, 'read'), []);
  assert.deepEqual(findPhrases(names, ''), []);
});

test('the same variant does not come twice in a row', () => {
  for (const roll of [0, 0.5, 0.999]) {
    assert.equal(pickPhrase(['a-1', 'a-2'], 'a-1', () => roll), 'a-2');
  }
  assert.equal(pickPhrase(['a-1'], 'a-1', () => 0), 'a-1');
  assert.equal(pickPhrase([], null), null);
});
