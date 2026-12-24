import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMOTION_IDS } from '../config/expressions.js';
import { ualClipById } from '../config/ualClips.js';
import { MOOD_CLIPS, MOOD_FACES, createAmbientEmotion } from './ambientEmotion.js';
import { ACTIVITIES, TALK_GESTURES } from './walkBehavior.js';

const FRAME = 1 / 30;

/** Same numbers every run. */
function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function run(ambient, seconds, clip, supported = EMOTION_IDS) {
  const faces = [];
  for (let t = 0; t < seconds; t += FRAME) {
    const face = ambient.update(FRAME, clip, supported);
    if (face) faces.push({ ...face, at: t });
  }
  return faces;
}

test('every mood names a real clip and real emotions', () => {
  for (const id of MOOD_CLIPS) assert.ok(ualClipById[id] || /^vrma-0[1-7]$/.test(id), id);
  for (const faces of MOOD_FACES) for (const id of Object.keys(faces)) assert.ok(EMOTION_IDS.includes(id), id);
  for (const id of TALK_GESTURES) assert.ok(MOOD_CLIPS.includes(id), id);
  assert.ok(Object.keys(ACTIVITIES).length > 0);
});

test('a gesture gets one face as it starts, and another when it starts again', () => {
  const ambient = createAmbientEmotion({ random: seeded(3) });
  let shown = 0;
  for (let key = 0; key < 100; key++) {
    const faces = run(ambient, 6, { clipId: 'vrma-03', key });
    assert.ok(faces.length <= 1);
    if (faces.length) {
      assert.ok(faces[0].at < 1);
      shown++;
    }
  }
  assert.ok(shown > 70 && shown < 97, `${shown} of 100`);
});

test('a long clip gets a face now and then, never the same twice in a row', () => {
  const faces = run(createAmbientEmotion({ random: seeded(5) }), 1200, { clipId: 'ual-walk' });
  assert.ok(faces.length >= 1200 / 36 && faces.length <= 1200 / 15, String(faces.length));
  for (let i = 1; i < faces.length; i++) {
    assert.notEqual(faces[i].expression, faces[i - 1].expression);
    assert.ok(faces[i].at - faces[i - 1].at > faces[i - 1].seconds);
  }
});

test('stays quiet after an asked-for emotion, for unknown clips and with no clip', () => {
  const ambient = createAmbientEmotion({ random: seeded(7) });
  ambient.hold(60);
  assert.equal(run(ambient, 59, { clipId: 'ual-dance' }).length, 0);
  assert.ok(run(ambient, 40, { clipId: 'ual-dance' }).length > 0);
  assert.equal(run(ambient, 100, null).length, 0);
  assert.equal(run(ambient, 100, { clipId: 'my-own-clip' }).length, 0);
});

test('only shows what the model has', () => {
  const ambient = createAmbientEmotion({ random: seeded(9) });
  const faces = run(ambient, 600, { clipId: 'ual-idle' }, ['sad']);
  assert.ok(faces.length > 0 && faces.every((face) => face.expression === 'sad'));
  assert.equal(run(ambient, 600, { clipId: 'ual-idle' }, []).length, 0);
});
