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

/** Which way the face points: degrees up and to the left. */
const mul = ([ax, ay, az, aw], [bx, by, bz, bw]) => [
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
  aw * bw - ax * bx - ay * by - az * bz,
];
const facing = (tracks, key) => {
  const [x, y, z, w] = ['hips', 'chest', 'neck', 'head']
    .map((bone) => Array.from(tracks[bone].values.subarray(key * 4, key * 4 + 4)))
    .reduce(mul);
  return {
    up: Math.asin(2 * (y * z - w * x)) / RAD,
    left: Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)) / RAD,
  };
};
const headAt = (down, left) => mul(about(1, left), about(0, down));

test('sitting: the face points forward and its small movements stay', () => {
  for (const id of ['ual-sitting-idle', 'ual-sitting-talking']) {
    const tracks = {
      hips: track(about(0, 0), about(0, 0), about(0, 0)),
      chest: track(about(0, 22), about(0, 22), about(0, 22)),
      neck: track(about(0, -11), about(0, -11), about(0, -11)),
      head: track(headAt(-4, 11), headAt(0, 11), headAt(4, 11)),
    };
    const before = [0, 1, 2].map((key) => facing(tracks, key));
    assert.ok(before[1].up < -9 && before[1].left > 9);
    polishAnimation(id, animation(tracks));
    const after = [0, 1, 2].map((key) => facing(tracks, key));
    near(after[1].up, 8, 0.1);
    near(after[1].left, 0, 0.1);
    near(after[0].up - after[2].up, before[0].up - before[2].up, 0.3);
    assert.ok(after[0].up - after[2].up > 7);
    near(angle(tracks.chest, 1, 0), 22); // the back, and the arms on it, stay
  }
});

test('sitting down and standing up: the head lifts gradually and the standing end is untouched', () => {
  const tracks = () => {
    const same = (q) => track(q, q, q, q, q);
    return { hips: same(about(0, 0)), chest: same(about(0, 20)), neck: same(about(0, -8)), head: same(about(1, 11)) };
  };
  const [plain, enter, exit] = [tracks(), tracks(), tracks()];
  polishAnimation('ual-sitting-enter', animation(enter));
  polishAnimation('ual-sitting-exit', animation(exit));
  const standing = facing(plain, 0).up;
  const ups = [0, 1, 2, 3, 4].map((key) => facing(enter, key).up);
  near(ups[0], standing);
  near(ups[4], 8, 0.1);
  near(facing(enter, 4).left, 0, 0.1);
  for (let key = 1; key < 5; key += 1) assert.ok(ups[key] > ups[key - 1]);
  for (let key = 0; key < 5; key += 1) near(facing(exit, key).up, ups[4 - key], 0.05);
});

test('other clips, user files and odd input stay as they are', () => {
  for (const id of ['vrma-01', undefined, 'constructor']) {
    const chest = track(about(0, 9));
    polishAnimation(id, animation({ chest }));
    near(angle(chest, 0, 0), 9);
  }
  assert.doesNotThrow(() => polishAnimation('vrma-03', animation({})));
  assert.doesNotThrow(() => polishAnimation('ual-walk', {}));
  assert.doesNotThrow(() => polishAnimation('ual-sitting-idle', animation({ head: track(about(0, 9)) })));
});
