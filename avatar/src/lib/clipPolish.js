/**
 * Small corrections to the bundled clips, applied once when a clip is loaded.
 * They work on the VRMAnimation itself (bone tracks in the VRM 1.0 rest pose),
 * so every model gets them and the .vrma files stay as their authors made them.
 */

const RAD = Math.PI / 180;

/** a * b for [x, y, z, w]. */
const multiply = ([ax, ay, az, aw], [bx, by, bz, bw]) => [
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
  aw * bw - ax * bx - ay * by - az * bz,
];

/** Rotation by `degrees` about one axis: 0 = x, 1 = y, 2 = z. */
const turn = (axis, degrees) => {
  const q = [0, 0, 0, Math.cos((degrees * RAD) / 2)];
  q[axis] = Math.sin((degrees * RAD) / 2);
  return q;
};

/** Rotation given as axis * degrees. */
const turnAbout = (...v) => {
  const angle = Math.hypot(...v);
  const scale = Math.sin((angle * RAD) / 2) / angle;
  return [...v.map((value) => value * scale), Math.cos((angle * RAD) / 2)];
};

/** From a to b by share t along the shorter way (normalised lerp: the angles here are small). */
const blend = (a, b, t) => {
  const sign = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  const q = a.map((value, i) => value * (1 - t) + b[i] * sign * t);
  const length = Math.hypot(...q);
  return q.map((value) => value / length);
};

const mapTrack = (track, change) => {
  if (!track) return;
  const { values, times } = track;
  for (let i = 0; i < times.length; i += 1) {
    const q = change(Array.from(values.subarray(i * 4, i * 4 + 4)), times[i]);
    values.set(q, i * 4);
  }
};

/**
 * The library's standing clips bend the ribcage 14-22° forward and let the head
 * look at the floor. Straighten the back by `lean` degrees and lift the head;
 * the arms keep hanging as they were.
 */
const straightenBack = ({ lean, head }) => (rotation) => {
  const half = lean / 2;
  for (const bone of ['chest', 'upperChest']) mapTrack(rotation.get(bone), (q) => multiply(turn(0, -half), q));
  mapTrack(rotation.get('neck'), (q) => multiply(turn(0, half), q));
  mapTrack(rotation.get('head'), (q) => multiply(turn(0, -head), q));
  for (const bone of ['leftUpperArm', 'rightUpperArm']) mapTrack(rotation.get(bone), (q) => multiply(turn(0, lean), q));
};

// Right hand of a finished peace sign, degrees: [axis, angle] turns, curl is +z.
const PEACE_HAND = {
  // The thumb rests on the folded ring finger.
  rightThumbMetacarpal: turnAbout(-4, -48, 22),
  rightThumbProximal: turn(1, -25),
  rightThumbDistal: turn(1, -18),
  rightIndexProximal: multiply(turn(1, 9), turn(2, 1)),
  rightIndexIntermediate: turn(2, 2),
  rightIndexDistal: turn(2, 2),
  rightMiddleProximal: multiply(turn(1, -8), turn(2, 1)),
  rightMiddleIntermediate: turn(2, 2),
  rightMiddleDistal: turn(2, 2),
  rightRingProximal: turn(2, 66),
  rightRingIntermediate: turn(2, 88),
  rightRingDistal: turn(2, 45),
  rightLittleProximal: turn(2, 70),
  rightLittleIntermediate: turn(2, 86),
  rightLittleDistal: turn(2, 45),
};

/** How far the ring finger is folded says how far the sign is made: open below 28°, done above 55°. */
const signShare = (q) => {
  const angle = (2 * Math.acos(Math.min(1, Math.abs(q[3])))) / RAD;
  const t = Math.min(1, Math.max(0, (angle - 28) / 27));
  return t * t * (3 - 2 * t);
};

/** The clip leaves the two raised fingers half bent and the folded ones half open. */
const finishPeaceSign = (rotation) => {
  const ring = rotation.get('rightRingIntermediate');
  if (!ring) return;
  const shares = new Map();
  mapTrack(ring, (q, time) => {
    shares.set(time, signShare(q));
    return q;
  });
  for (const [bone, pose] of Object.entries(PEACE_HAND)) {
    mapTrack(rotation.get(bone), (q, time) => blend(q, pose, shares.get(time) ?? 0));
  }
};

const NO_TURN = [0, 0, 0, 1];
const inverse = ([x, y, z, w]) => [-x, -y, -z, w];
const smooth = (t) => t * t * (3 - 2 * t);

/** The track's rotation at a moment between its keys. */
const sample = (track, time) => {
  if (!track) return NO_TURN;
  const { times, values } = track;
  const key = (i) => Array.from(values.subarray(i * 4, i * 4 + 4));
  let next = 0;
  while (next < times.length && times[next] < time) next += 1;
  if (next === 0) return key(0);
  if (next === times.length) return key(next - 1);
  return blend(key(next - 1), key(next), (time - times[next - 1]) / (times[next] - times[next - 1]));
};

/** Degrees above level: seated, the avatar is lower than the camera, and a level face seems to look down. */
const SEATED_LIFT = 8;
const BELOW_NECK = ['hips', 'spine', 'chest', 'upperChest'];

/**
 * The sitting clips look at the floor and aside: the head hangs 10-20° down and
 * is turned 11° to the left. Take away that lasting turn, half in the neck and
 * half in the head, so that the face points forward (a little up, to the
 * camera) and its small movements stay. Sitting down and standing up get the
 * correction as a growing or fading share: a body bending forward looks where
 * it sits.
 *
 * @param {'enter' | 'seated' | 'exit'} part
 */
const faceForward = (part) => (rotation) => {
  const neck = rotation.get('neck');
  const head = rotation.get('head');
  if (!neck?.times.length || !head?.times.length) return;
  const end = head.times[head.times.length - 1];
  const below = (time) => BELOW_NECK.reduce((q, bone) => multiply(q, sample(rotation.get(bone), time)), NO_TURN);
  const facing = (time) => multiply(multiply(below(time), sample(neck, time)), sample(head, time));

  let lasting;
  if (part === 'enter') lasting = facing(end);
  else if (part === 'exit') lasting = facing(0);
  else lasting = Array.from(head.times, facing).reduce((mean, q, i) => blend(mean, q, 1 / (i + 1)));

  const forward = multiply(turn(0, -SEATED_LIFT), inverse(lasting));
  const share = (time) => {
    if (part === 'seated' || end <= 0) return 1;
    return smooth(Math.min(1, Math.max(0, part === 'enter' ? time / end : 1 - time / end)));
  };
  const correction = (time, amount) => blend(NO_TURN, forward, share(time) * amount);

  // Where the head has to look, taken before the neck under it changes.
  const wanted = new Map(Array.from(head.times, (time) => [time, multiply(correction(time, 1), facing(time))]));
  mapTrack(neck, (q, time) => {
    const base = below(time);
    return multiply(inverse(base), multiply(correction(time, 0.5), multiply(base, q)));
  });
  mapTrack(head, (_, time) => multiply(inverse(multiply(below(time), sample(neck, time))), wanted.get(time)));
};

/** @type {Record<string, (rotation: Map<string, { times: Float32Array, values: Float32Array }>) => void>} */
const POLISH = {
  'vrma-03': finishPeaceSign,
  'ual-walk': straightenBack({ lean: 16, head: 4 }),
  'ual-walk-formal': straightenBack({ lean: 12, head: 5 }),
  'ual-idle': straightenBack({ lean: 16, head: 2 }),
  'ual-idle-talking': straightenBack({ lean: 16, head: 2 }),
  'ual-sitting-enter': faceForward('enter'),
  'ual-sitting-idle': faceForward('seated'),
  'ual-sitting-talking': faceForward('seated'),
  'ual-sitting-exit': faceForward('exit'),
};

/**
 * Corrects a freshly loaded animation in place. Call once per loaded file.
 *
 * @template T
 * @param {string | undefined} id Bundled animation id; anything else is left alone.
 * @param {T & { humanoidTracks?: { rotation: Map<string, any> } }} animation
 * @returns {T}
 */
export function polishAnimation(id, animation) {
  const rotation = animation?.humanoidTracks?.rotation;
  if (id && rotation && Object.hasOwn(POLISH, id)) POLISH[id](rotation);
  return animation;
}
