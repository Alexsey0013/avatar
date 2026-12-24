import assert from 'node:assert/strict';
import test from 'node:test';
import { SPEECH_SHARE, createFaceEmotion, mapEmotions } from './faceEmotion.js';

const FRAME = 1 / 60;

function run(face, seconds, talking = false) {
  let last = null;
  let ended = 0;
  for (let t = 0; t < seconds; t += FRAME) {
    last = face.update(FRAME, talking);
    if (last.ended) ended += 1;
  }
  return { ...last, ended };
}

test('an emotion fades in, holds, and fades back to exactly nothing', () => {
  const face = createFaceEmotion();
  face.show({ expression: 'happy', seconds: 2, intensity: 1 });
  assert.ok(face.update(FRAME, false).weights.happy < 0.3, 'no jump on the first frame');
  assert.ok(run(face, 1).weights.happy > 0.99);
  const after = run(face, 4);
  assert.equal(after.ended, 1);
  assert.equal(after.total, 0);
});

test('a second emotion crossfades with the first and restarts the hold', () => {
  const face = createFaceEmotion();
  face.show({ expression: 'happy', seconds: 1, intensity: 1 });
  run(face, 0.9);
  face.show({ expression: 'sad', seconds: 3, intensity: 0.6 });
  const mid = face.update(FRAME, false);
  assert.ok(mid.weights.happy > 0.5 && mid.weights.sad > 0);
  const later = run(face, 2.5);
  assert.equal(later.ended, 0);
  assert.equal(later.weights.happy, 0);
  assert.ok(Math.abs(later.weights.sad - 0.6) < 0.01);
});

test('the emotion is softer while talking', () => {
  const face = createFaceEmotion();
  face.show({ expression: 'surprised', seconds: 10, intensity: 1 });
  assert.ok(Math.abs(run(face, 2, true).weights.surprised - SPEECH_SHARE) < 0.01);
  assert.ok(run(face, 2, false).weights.surprised > 0.99);
});

test('neutral clears the face, reset does it at once', () => {
  const face = createFaceEmotion();
  face.show({ expression: 'angry', seconds: 10, intensity: 1 });
  run(face, 1);
  face.show({ expression: 'neutral', seconds: 4, intensity: 1 });
  const cleared = run(face, 3);
  assert.equal(cleared.total, 0);
  assert.equal(cleared.ended, 0);

  face.show({ expression: 'angry', seconds: 10, intensity: 1 });
  run(face, 1);
  face.reset();
  assert.equal(face.update(FRAME, false).total, 0);
});

test('mapEmotions finds custom spellings and skips what a model lacks', () => {
  assert.deepEqual(mapEmotions(['happy', 'angry', 'sad', 'relaxed', 'Surprised', 'aa']), {
    happy: 'happy',
    angry: 'angry',
    sad: 'sad',
    relaxed: 'relaxed',
    surprised: 'Surprised',
  });
  assert.deepEqual(mapEmotions(['aa', 'blink']), {});
});
