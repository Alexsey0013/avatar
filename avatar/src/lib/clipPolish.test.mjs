import assert from 'node:assert/strict';
import test from 'node:test';
import { polishAnimation } from './clipPolish.js';

const RAD = Math.PI / 180;
const about = (axis, degrees) => {
  const q = [0, 0, 0, Math.cos((degrees * RAD) / 2)];
  q[axis] = Math.sin((degrees * RAD) / 2);
  return q;
};
const track = (...keys) => ({
  times: Float32Array.from(keys.map((_, i) => i)),
  values: Float32Array.from(keys.flat()),
});
const angle = (t, key, axis) => (2 * Math.atan2(t.values[key * 4 + axis], t.values[key * 4 + 3])) / RAD;
const animation = (tracks) => ({ humanoidTracks: { rotation: new Map(Object.entries(tracks)) } });
const near = (actual, expected, slack = 0.01) => assert.ok(Math.abs(actual - expected) < slack, `${actual} is not ${expected}`);

test('walk: the back straightens, the head lifts, the arms keep their direction', () => {
  const tracks = {
    chest: track(about(0, 9)),
    upperChest: track(about(0, 9)),
    neck: track(about(0, -9)),
    head: track(about(0, 6)),
    leftUpperArm: track(about(0, 0)),
  };
  polishAnimation('ual-walk', animation(tracks));
  const [chest, upper, neck, head, arm] = Object.values(tracks).map((t) => angle(t, 0, 0));
  near(chest + upper, 2);
  near(chest + upper + neck + head, 3);
  near(chest + upper + arm, 18);
});

test('peace sign: raised fingers open and folded ones close only while the sign is held', () => {
  const tracks = {
    rightRingIntermediate: track(about(2, 18), about(2, 64)),
    rightIndexIntermediate: track(about(2, 20), about(2, 15)),
    rightMiddleDistal: track(about(2, 11), about(2, 16)),
  };
  polishAnimation('vrma-03', animation(tracks));
  near(angle(tracks.rightRingIntermediate, 0, 2), 18);
  near(angle(tracks.rightIndexIntermediate, 0, 2), 20);
  near(angle(tracks.rightRingIntermediate, 1, 2), 88);
  near(angle(tracks.rightIndexIntermediate, 1, 2), 2);
  near(angle(tracks.rightMiddleDistal, 1, 2), 2);
});

test('other clips, user files and odd input stay as they are', () => {
  for (const id of ['vrma-01', undefined, 'constructor']) {
    const chest = track(about(0, 9));
    polishAnimation(id, animation({ chest }));
    near(angle(chest, 0, 0), 9);
  }
  assert.doesNotThrow(() => polishAnimation('vrma-03', animation({})));
  assert.doesNotThrow(() => polishAnimation('ual-walk', {}));
});
