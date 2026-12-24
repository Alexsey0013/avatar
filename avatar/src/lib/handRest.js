import * as THREE from 'three';

/**
 * Sitting: the hands lie on the thighs, not in them. The sitting clips are only
 * joint turns, so where the hands land depends on the model's arms and on how
 * full its thighs are. Once per model the thighs and hands are measured in the
 * seated pose; then on every frame a hand that is too low is put on the surface
 * and the arm follows it (two-bone IK), palm turned as in the clip.
 *
 * Everything is in the space of the normalized upper leg: -y runs to the knee,
 * the front of the thigh (its top when seated) is +z (-z in VRM 0.x).
 */

const SIDES = ['left', 'right'];
/** The clips this is for; other poses keep their arms as they are. */
export const SEATED_CLIPS = new Set(['ual-sitting-enter', 'ual-sitting-idle', 'ual-sitting-talking', 'ual-sitting-exit']);
/** The clip whose pose the measurement is made in. */
export const SEATED_POSE_CLIP = 'ual-sitting-idle';

const CELL = 0.012;
/** Share of the hand's skin that has to be above the thigh: a fingertip may sink in a little. */
const CLEAR_SHARE = 0.94;
const CLEARANCE = 0.003;
/** Thigh turned forward by this much (degrees): the hands start to rest … rest fully. */
const FLEX_START = 25;
const FLEX_FULL = 65;
/** Metres over which a hand coming down is caught, so that it lands without a knock. */
const SOFT = 0.02;
const FADE_SECONDS = 0.4;
/** The wrist is at least this far down the thigh (share of its length): short arms would end in the lap. */
const WRIST_ALONG = 0.42;
const SETTLE_FRAMES = 60;

const smoothstep = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);

/** max(a, b) with a rounded corner of size k. */
export const softMax = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + (h * h * k) / 4;
};

/**
 * Where the elbow goes when the wrist moves to `target`: same bone lengths,
 * bent to the same side as before. `target` is pulled in if the arm is too short.
 *
 * @param {THREE.Vector3} shoulder
 * @param {THREE.Vector3} elbow
 * @param {THREE.Vector3} wrist
 * @param {THREE.Vector3} target changed in place when out of reach
 * @returns {THREE.Vector3}
 */
export function bendElbow(shoulder, elbow, wrist, target) {
  const upper = shoulder.distanceTo(elbow);
  const lower = elbow.distanceTo(wrist);
  const line = target.clone().sub(shoulder);
  const reach = THREE.MathUtils.clamp(line.length(), Math.abs(upper - lower) + 1e-4, (upper + lower) * 0.998);
  line.normalize();
  target.copy(shoulder).addScaledVector(line, reach);
  const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
  const side = elbow.clone().sub(shoulder);
  side.addScaledVector(line, -side.dot(line));
  if (side.lengthSq() < 1e-10) side.set(0, 0, -1).addScaledVector(line, line.z);
  side.normalize();
  return shoulder
    .clone()
    .addScaledVector(line, along)
    .addScaledVector(side, Math.sqrt(Math.max(0, upper * upper - along * along)));
}

/**
 * How high the wrist must be for the hand to lie on the surface.
 *
 * @param {number[][]} surface points [x, y, height] of the thigh
 * @param {number[][]} hand points [x, y, height] of the hand, from the wrist
 * @param {number} x where the wrist is
 * @param {number} y
 * @returns {number} -Infinity if there is nothing under the hand
 */
export function restHeight(surface, hand, x, y) {
  const top = new Map();
  const key = (i, j) => i * 4096 + j;
  for (const [px, py, h] of surface) {
    const i = Math.round(px / CELL);
    const j = Math.round(py / CELL);
    for (let di = -1; di <= 1; di += 1) {
      for (let dj = -1; dj <= 1; dj += 1) {
        const k = key(i + di, j + dj);
        // Neighbours close the gaps between sparse vertices.
        if (!(top.get(k) >= h)) top.set(k, h);
      }
    }
  }
  const needed = [];
  for (const [px, py, h] of hand) {
    const t = top.get(key(Math.round((x + px) / CELL), Math.round((y + py) / CELL)));
    needed.push(t === undefined ? -Infinity : t - h);
  }
  needed.sort((a, b) => a - b);
  return (needed[Math.floor((needed.length - 1) * CLEAR_SHARE)] ?? -Infinity) + CLEARANCE;
}

const HAND = /Hand$|Thumb|Index|Middle|Ring|Little/;

/** Skin vertices of the thighs and hands, by the bone that moves each most. */
function collectSkin(vrm) {
  const boneOf = new Map();
  for (const [name, bone] of Object.entries(vrm.humanoid.humanBones)) if (bone?.node) boneOf.set(bone.node, name);
  const partOf = new Map();
  const part = (bone) => {
    if (partOf.has(bone)) return partOf.get(bone);
    let node = bone;
    while (node && !boneOf.has(node)) node = node.parent;
    const name = node ? boneOf.get(node) : '';
    let result = null;
    if (HAND.test(name)) result = name.startsWith('left') ? 'leftHand' : 'rightHand';
    // Hips and waist carry skirts and belts: the hand goes on top of them too.
    else if (name.endsWith('UpperLeg') || name === 'hips' || name === 'spine') result = 'thigh';
    partOf.set(bone, result);
    return result;
  };

  const skin = { leftHand: [], rightHand: [], thigh: [] };
  vrm.scene.traverse((mesh) => {
    if (!mesh.isSkinnedMesh || !mesh.visible) return;
    const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
    if (!skinIndex || !skinWeight) return;
    const used = new Uint8Array(position.count);
    const { index } = mesh.geometry;
    if (index) for (let i = 0; i < index.count; i += 1) used[index.getX(i)] = 1;
    else used.fill(1);
    for (let v = 0; v < position.count; v += 1) {
      if (!used[v]) continue;
      let best = 0;
      for (let c = 1; c < 4; c += 1) if (skinWeight.getComponent(v, c) > skinWeight.getComponent(v, best)) best = c;
      const name = part(mesh.skeleton.bones[skinIndex.getComponent(v, best)]);
      if (name) skin[name].push([mesh, v]);
    }
  });
  return skin;
}

/** Puts the first frame of an animation on the model's normalized bones. */
function pose(vrm, rotation) {
  const old = vrm.meta?.metaVersion === '0';
  for (const [name, track] of rotation) {
    const node = vrm.humanoid.getNormalizedBoneNode(name);
    if (!node) continue;
    const [x, y, z, w] = track.values;
    node.quaternion.set(old ? -x : x, y, old ? -z : z, w);
  }
}

/**
 * @param {import('@pixiv/three-vrm').VRM} vrm
 */
export function createHandRest(vrm) {
  const front = vrm.meta?.metaVersion === '0' ? -1 : 1;
  const node = (name) => vrm.humanoid?.getNormalizedBoneNode(name) ?? null;
  const arms = SIDES.map((side) => ({
    side,
    leg: node(`${side}UpperLeg`),
    knee: node(`${side}LowerLeg`),
    upper: node(`${side}UpperArm`),
    lower: node(`${side}LowerArm`),
    hand: node(`${side}Hand`),
    /** Least place of the wrist in the leg's space; null: not measured, or nothing to rest on. */
    rest: null,
    before: null,
  })).filter((arm) => arm.leg && arm.knee && arm.upper && arm.lower && arm.hand);
  let share = 0;

  /** @param {Map<string, { values: Float32Array }>} rotation tracks of the seated pose */
  const measure = (rotation) => {
    const saved = Object.keys(vrm.humanoid.humanBones).map((name) => {
      const bone = node(name);
      return bone && [bone, bone.quaternion.clone()];
    });
    const skin = collectSkin(vrm);
    pose(vrm, rotation);
    vrm.humanoid.update();
    vrm.scene.updateWorldMatrix(true, true);
    // A skirt falls on the thighs only after a while.
    vrm.nodeConstraintManager?.update();
    vrm.springBoneManager?.reset();
    for (let i = 0; i < SETTLE_FRAMES; i += 1) vrm.springBoneManager?.update(1 / 60);
    vrm.scene.updateWorldMatrix(true, true);

    const point = new THREE.Vector3();
    const toLeg = new THREE.Matrix4();
    for (const arm of arms) {
      toLeg.copy(arm.leg.matrixWorld).invert();
      const read = ([mesh, v]) => {
        mesh.getVertexPosition(v, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(toLeg);
        return [point.x, point.y, point.z * front];
      };
      const wrist = arm.hand.getWorldPosition(new THREE.Vector3()).applyMatrix4(toLeg);
      const hand = skin[`${arm.side}Hand`].map(read).map(([x, y, h]) => [x - wrist.x, y - wrist.y, h - wrist.z * front]);
      if (!hand.length) continue;
      const surface = skin.thigh.map(read);
      const length = arm.knee.position.length();
      const y = Math.min(wrist.y, -WRIST_ALONG * length);
      const height = restHeight(surface, hand, wrist.x, y);
      if (Number.isFinite(height)) arm.rest = { y, height };
    }

    for (const entry of saved) entry?.[0].quaternion.copy(entry[1]);
    vrm.humanoid.update();
    vrm.nodeConstraintManager?.update();
    vrm.scene.updateWorldMatrix(true, true);
    vrm.springBoneManager?.reset();
  };

  /** Undo the last frame's correction. The mixer skips values that did not change in the clip. */
  const release = () => {
    for (const arm of arms) {
      if (!arm.before) continue;
      arm.upper.quaternion.copy(arm.before[0]);
      arm.lower.quaternion.copy(arm.before[1]);
      arm.hand.quaternion.copy(arm.before[2]);
      arm.before = null;
    }
  };

  const vec = () => new THREE.Vector3();
  const quat = () => new THREE.Quaternion();
  const [shoulder, elbow, wrist, target, from, to] = Array.from({ length: 6 }, vec);
  const [upperTurn, lowerTurn, handTurn, parentTurn, swing] = Array.from({ length: 5 }, quat);

  const apply = (arm) => {
    const down = to.set(0, -1, 0).applyQuaternion(arm.leg.quaternion);
    const flex = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(-down.y, -1, 1)));
    const weight = share * smoothstep(flex, FLEX_START, FLEX_FULL);
    if (weight <= 0) return;

    arm.leg.updateWorldMatrix(true, false);
    arm.hand.updateWorldMatrix(true, false);
    arm.hand.getWorldPosition(wrist);
    target.copy(wrist);
    arm.leg.worldToLocal(target);
    const height = target.z * front;
    // A hand lifted off the thigh (talking) is the clip's own business.
    const near = 1 - smoothstep(height - arm.rest.height, 0.02, 0.12);
    const raised = softMax(height, arm.rest.height, SOFT);
    target.y += (Math.min(target.y, arm.rest.y) - target.y) * near * weight;
    target.z = (height + (raised - height) * weight) * front;
    arm.leg.localToWorld(target);
    if (target.distanceToSquared(wrist) < 1e-10) return;

    arm.before = [arm.upper.quaternion.clone(), arm.lower.quaternion.clone(), arm.hand.quaternion.clone()];
    arm.upper.getWorldPosition(shoulder);
    arm.lower.getWorldPosition(elbow);
    arm.upper.getWorldQuaternion(upperTurn);
    arm.lower.getWorldQuaternion(lowerTurn);
    arm.hand.getWorldQuaternion(handTurn);
    arm.upper.parent.getWorldQuaternion(parentTurn);
    const bent = bendElbow(shoulder, elbow, wrist, target);

    swing.setFromUnitVectors(from.copy(elbow).sub(shoulder).normalize(), to.copy(bent).sub(shoulder).normalize());
    upperTurn.premultiply(swing);
    swing.setFromUnitVectors(from.copy(wrist).sub(elbow).normalize(), to.copy(target).sub(bent).normalize());
    lowerTurn.premultiply(swing);
    arm.upper.quaternion.copy(parentTurn.invert().multiply(upperTurn));
    arm.lower.quaternion.copy(upperTurn.invert().multiply(lowerTurn));
    arm.hand.quaternion.copy(lowerTurn.invert().multiply(handTurn));
  };

  return {
    measure,
    release,
    /** After the mixer, before vrm.update(). @param {boolean} seated is a sitting clip playing? */
    update(delta, seated) {
      share = THREE.MathUtils.clamp(share + ((seated ? 1 : -1) * delta) / FADE_SECONDS, 0, 1);
      if (share > 0) for (const arm of arms) if (arm.rest) apply(arm);
    },
  };
}
