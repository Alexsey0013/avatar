#!/usr/bin/env node
/**
 * Convert clips of Quaternius' Universal Animation Library (CC0) to .vrma.
 *
 *   node scripts/retarget-ual.mjs <UAL1_Standard.glb> <outDir> Walk_Loop=walk Idle_Talking_Loop=idle-talking
 *
 * The library's skeleton is the UE mannequin (pelvis, spine_01..03, upperarm_l…).
 * For every frame each mapped bone's world rotation is taken relative to the
 * same bone in the library's T-pose (the A_TPose clip's most T-like frame):
 * that is exactly a VRM normalized bone's world rotation, because VRM's rest
 * pose is a T-pose with identity rotations facing +Z. The .vrma written here
 * has identity rest rotations too, so @pixiv/three-vrm-animation reads the
 * local rotations back unchanged.
 *
 * Use the clips without root motion (UAL1_Standard.glb, not *_RM.glb): the
 * avatar walks in place and the app moves the window instead.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

const FPS = 30;

/** VRM humanoid bone → UE mannequin bone in the library. */
const BONE_MAP = {
  hips: 'pelvis',
  spine: 'spine_01',
  chest: 'spine_02',
  upperChest: 'spine_03',
  neck: 'neck_01',
  head: 'Head',
  leftShoulder: 'clavicle_l',
  leftUpperArm: 'upperarm_l',
  leftLowerArm: 'lowerarm_l',
  leftHand: 'hand_l',
  rightShoulder: 'clavicle_r',
  rightUpperArm: 'upperarm_r',
  rightLowerArm: 'lowerarm_r',
  rightHand: 'hand_r',
  leftUpperLeg: 'thigh_l',
  leftLowerLeg: 'calf_l',
  leftFoot: 'foot_l',
  leftToes: 'ball_l',
  rightUpperLeg: 'thigh_r',
  rightLowerLeg: 'calf_r',
  rightFoot: 'foot_r',
  rightToes: 'ball_r',
  leftThumbMetacarpal: 'thumb_01_l',
  leftThumbProximal: 'thumb_02_l',
  leftIndexProximal: 'index_01_l',
  leftIndexIntermediate: 'index_02_l',
  leftMiddleProximal: 'middle_01_l',
  leftMiddleIntermediate: 'middle_02_l',
  leftRingProximal: 'ring_01_l',
  leftRingIntermediate: 'ring_02_l',
  leftLittleProximal: 'pinky_01_l',
  leftLittleIntermediate: 'pinky_02_l',
  rightThumbMetacarpal: 'thumb_01_r',
  rightThumbProximal: 'thumb_02_r',
  rightIndexProximal: 'index_01_r',
  rightIndexIntermediate: 'index_02_r',
  rightMiddleProximal: 'middle_01_r',
  rightMiddleIntermediate: 'middle_02_r',
  rightRingProximal: 'ring_01_r',
  rightRingIntermediate: 'ring_02_r',
  rightLittleProximal: 'pinky_01_r',
  rightLittleIntermediate: 'pinky_02_r',
};

/** VRM humanoid parent of each mapped bone (null for hips). */
const VRM_PARENT = {
  hips: null,
  spine: 'hips',
  chest: 'spine',
  upperChest: 'chest',
  neck: 'upperChest',
  head: 'neck',
  leftShoulder: 'upperChest',
  leftUpperArm: 'leftShoulder',
  leftLowerArm: 'leftUpperArm',
  leftHand: 'leftLowerArm',
  rightShoulder: 'upperChest',
  rightUpperArm: 'rightShoulder',
  rightLowerArm: 'rightUpperArm',
  rightHand: 'rightLowerArm',
  leftUpperLeg: 'hips',
  leftLowerLeg: 'leftUpperLeg',
  leftFoot: 'leftLowerLeg',
  leftToes: 'leftFoot',
  rightUpperLeg: 'hips',
  rightLowerLeg: 'rightUpperLeg',
  rightFoot: 'rightLowerLeg',
  rightToes: 'rightFoot',
};
for (const side of ['left', 'right']) {
  const hand = `${side}Hand`;
  VRM_PARENT[`${side}ThumbMetacarpal`] = hand;
  VRM_PARENT[`${side}ThumbProximal`] = `${side}ThumbMetacarpal`;
  for (const finger of ['Index', 'Middle', 'Ring', 'Little']) {
    VRM_PARENT[`${side}${finger}Proximal`] = hand;
    VRM_PARENT[`${side}${finger}Intermediate`] = `${side}${finger}Proximal`;
  }
}

// ---------------------------------------------------------------- glb reading

const COMPONENT = { 5126: Float32Array, 5123: Uint16Array, 5121: Uint8Array, 5125: Uint32Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export function readGlb(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${file} is not a glb`);
  const jsonLength = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLength).toString('utf8'));
  const binStart = 20 + jsonLength + 8;
  const bin = buf.subarray(binStart, binStart + buf.readUInt32LE(20 + jsonLength));
  return { json, bin };
}

function readAccessor({ json, bin }, index) {
  const accessor = json.accessors[index];
  if (accessor.normalized) throw new Error('normalized accessors are not supported');
  const view = json.bufferViews[accessor.bufferView];
  const Type = COMPONENT[accessor.componentType];
  const size = SIZE[accessor.type];
  const offset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const stride = view.byteStride ?? size * Type.BYTES_PER_ELEMENT;
  const out = new Float32Array(accessor.count * size);
  const data = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  for (let i = 0; i < accessor.count; i++) {
    for (let c = 0; c < size; c++) {
      const at = offset + i * stride + c * Type.BYTES_PER_ELEMENT;
      out[i * size + c] = Type === Float32Array ? data.getFloat32(at, true) : data.getUint16(at, true);
    }
  }
  return { values: out, size };
}

// ------------------------------------------------------------ pose sampling

function makeSkeleton(glb) {
  const nodes = glb.json.nodes.map((node) => ({
    name: node.name,
    parent: null,
    t: new THREE.Vector3().fromArray(node.translation ?? [0, 0, 0]),
    r: new THREE.Quaternion().fromArray(node.rotation ?? [0, 0, 0, 1]),
    s: new THREE.Vector3().fromArray(node.scale ?? [1, 1, 1]),
  }));
  glb.json.nodes.forEach((node, index) => (node.children ?? []).forEach((child) => (nodes[child].parent = index)));
  return nodes;
}

function loadClip(glb, name) {
  const animation = glb.json.animations.find((a) => a.name === name);
  if (!animation) throw new Error(`clip ${name} not found`);
  let duration = 0;
  const channels = animation.channels.map((channel) => {
    const sampler = animation.samplers[channel.sampler];
    const times = readAccessor(glb, sampler.input).values;
    const output = readAccessor(glb, sampler.output);
    duration = Math.max(duration, times[times.length - 1]);
    return { node: channel.target.node, path: channel.target.path, times, ...output, step: sampler.interpolation === 'STEP' };
  });
  return { name, duration, channels };
}

function sampleChannel(channel, time, target) {
  const { times, values, size } = channel;
  let i = 0;
  while (i < times.length - 1 && times[i + 1] <= time) i++;
  const j = Math.min(i + 1, times.length - 1);
  const span = times[j] - times[i];
  const alpha = channel.step || span <= 0 ? 0 : Math.min(1, Math.max(0, (time - times[i]) / span));
  if (size === 4) {
    const a = new THREE.Quaternion().fromArray(values, i * 4);
    const b = new THREE.Quaternion().fromArray(values, j * 4);
    return target.copy(a).slerp(b, alpha);
  }
  const a = new THREE.Vector3().fromArray(values, i * 3);
  const b = new THREE.Vector3().fromArray(values, j * 3);
  return target.copy(a).lerp(b, alpha);
}

/** World matrices of every node at a time of a clip (null clip = rest). */
function worldPose(skeleton, clip, time) {
  const locals = skeleton.map((n) => ({ t: n.t.clone(), r: n.r.clone(), s: n.s.clone() }));
  for (const channel of clip?.channels ?? []) {
    const local = locals[channel.node];
    if (channel.path === 'rotation') sampleChannel(channel, time, local.r);
    else if (channel.path === 'translation') sampleChannel(channel, time, local.t);
    else if (channel.path === 'scale') sampleChannel(channel, time, local.s);
  }
  const world = new Array(skeleton.length);
  const resolve = (index) => {
    if (world[index]) return world[index];
    const { t, r, s } = locals[index];
    const matrix = new THREE.Matrix4().compose(t, r, s);
    const parent = skeleton[index].parent;
    world[index] = parent == null ? matrix : resolve(parent).clone().multiply(matrix);
    return world[index];
  };
  skeleton.forEach((_, index) => resolve(index));
  return world;
}

function decompose(matrix) {
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  matrix.decompose(position, rotation, new THREE.Vector3());
  return { position, rotation };
}

// ---------------------------------------------------------- retargeting

function findTPose(glb, skeleton, index) {
  const clip = loadClip(glb, 'A_TPose');
  let best = null;
  for (let time = 0; time <= clip.duration + 1e-6; time += 1 / FPS) {
    const world = worldPose(skeleton, clip, time);
    const pos = (bone) => decompose(world[index[bone]]).position;
    // Arms level: upper arm → hand has no height change.
    const left = pos('hand_l').sub(pos('upperarm_l')).normalize();
    const right = pos('hand_r').sub(pos('upperarm_r')).normalize();
    const score = Math.abs(left.y) + Math.abs(right.y);
    if (!best || score < best.score) best = { time, score, world };
  }
  return best;
}

/** Rotation that turns the T-pose to face +Z with its left side on +X. */
function facingFix(world, index) {
  const pos = (bone) => decompose(world[index[bone]]).position;
  const toLeft = pos('upperarm_l').sub(pos('upperarm_r'));
  toLeft.y = 0;
  toLeft.normalize();
  // Facing +Z means the character's left is +X.
  const angle = Math.atan2(toLeft.z, toLeft.x);
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
}

export function retargetClip(glb, clipName) {
  const skeleton = makeSkeleton(glb);
  const index = Object.fromEntries(skeleton.map((n, i) => [n.name, i]));
  for (const source of Object.values(BONE_MAP)) {
    if (index[source] == null) throw new Error(`bone ${source} missing in the library`);
  }
  const tpose = findTPose(glb, skeleton, index);
  const fix = facingFix(tpose.world, index);
  const fixMatrix = new THREE.Matrix4().makeRotationFromQuaternion(fix);

  const restWorld = {};
  for (const [bone, source] of Object.entries(BONE_MAP)) {
    const { position, rotation } = decompose(fixMatrix.clone().multiply(tpose.world[index[source]]));
    restWorld[bone] = { position, inverseRotation: rotation.invert() };
  }

  const clip = loadClip(glb, clipName);
  const frames = Math.max(2, Math.round(clip.duration * FPS) + 1);
  const times = new Float32Array(frames);
  const rotations = Object.fromEntries(Object.keys(BONE_MAP).map((bone) => [bone, new Float32Array(frames * 4)]));
  const hipsTranslation = new Float32Array(frames * 3);
  const feet = { left: [], right: [] };

  for (let frame = 0; frame < frames; frame++) {
    const time = Math.min(clip.duration, frame / FPS);
    times[frame] = time;
    const world = worldPose(skeleton, clip, time);
    const delta = {};
    for (const [bone, source] of Object.entries(BONE_MAP)) {
      const { position, rotation } = decompose(fixMatrix.clone().multiply(world[index[source]]));
      // VRM normalized world rotation = rotation away from the T-pose.
      delta[bone] = rotation.multiply(restWorld[bone].inverseRotation);
      if (bone === 'hips') position.toArray(hipsTranslation, frame * 3);
      if (bone === 'leftFoot') feet.left.push(position);
      if (bone === 'rightFoot') feet.right.push(position);
    }
    for (const bone of Object.keys(BONE_MAP)) {
      const parent = VRM_PARENT[bone];
      const local = parent ? delta[parent].clone().invert().multiply(delta[bone]) : delta[bone].clone();
      local.normalize().toArray(rotations[bone], frame * 4);
    }
  }
  // Keep quaternions on one hemisphere so linear interpolation does not flip.
  for (const values of Object.values(rotations)) {
    for (let f = 1; f < frames; f++) {
      const dot = values[f * 4] * values[f * 4 - 4] + values[f * 4 + 1] * values[f * 4 - 3] + values[f * 4 + 2] * values[f * 4 - 2] + values[f * 4 + 3] * values[f * 4 - 1];
      if (dot < 0) for (let c = 0; c < 4; c++) values[f * 4 + c] *= -1;
    }
  }
  const hipsHeight = restWorld.hips.position.y;
  return {
    times,
    rotations,
    hipsTranslation,
    restWorld,
    duration: clip.duration,
    groundSpeed: measureGroundSpeed(times, feet) / hipsHeight,
  };
}

/**
 * How fast a planted foot slides back under the body (m/s): the speed the
 * body would travel at with the feet locked. 0 for clips that do not step.
 */
function measureGroundSpeed(times, feet) {
  let distance = 0;
  let time = 0;
  for (let f = 1; f < times.length; f++) {
    const dt = times[f] - times[f - 1];
    const ground = Math.min(feet.left[f].y, feet.right[f].y);
    for (const side of ['left', 'right']) {
      const now = feet[side][f];
      if (now.y < ground + 0.015) {
        distance += feet[side][f - 1].z - now.z;
        time += dt;
      }
    }
  }
  const speed = time > 0 ? distance / time : 0;
  return speed > 0.05 ? speed : 0;
}

// ------------------------------------------------------------ vrma writing

export function buildVrma({ times, rotations, hipsTranslation, restWorld }) {
  const bones = Object.keys(BONE_MAP);
  const nodeOf = Object.fromEntries(bones.map((bone, i) => [bone, i]));
  const nodes = bones.map((bone) => {
    const parent = VRM_PARENT[bone];
    const offset = parent
      ? restWorld[bone].position.clone().sub(restWorld[parent].position)
      : restWorld[bone].position.clone();
    const children = bones.filter((b) => VRM_PARENT[b] === bone).map((b) => nodeOf[b]);
    return { name: bone, translation: offset.toArray().map((v) => +v.toFixed(6)), ...(children.length ? { children } : {}) };
  });

  const chunks = [];
  let byteLength = 0;
  const bufferViews = [];
  const accessors = [];
  function addAccessor(array, type, withBounds) {
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: bytes.length });
    chunks.push(bytes);
    byteLength += bytes.length;
    const accessor = { bufferView: bufferViews.length - 1, componentType: 5126, count: array.length / SIZE[type], type };
    if (withBounds) Object.assign(accessor, { min: [array[0]], max: [array[array.length - 1]] });
    accessors.push(accessor);
    return accessors.length - 1;
  }

  const input = addAccessor(times, 'SCALAR', true);
  const samplers = [];
  const channels = [];
  for (const bone of bones) {
    samplers.push({ input, output: addAccessor(rotations[bone], 'VEC4'), interpolation: 'LINEAR' });
    channels.push({ sampler: samplers.length - 1, target: { node: nodeOf[bone], path: 'rotation' } });
  }
  samplers.push({ input, output: addAccessor(hipsTranslation, 'VEC3'), interpolation: 'LINEAR' });
  channels.push({ sampler: samplers.length - 1, target: { node: nodeOf.hips, path: 'translation' } });

  const json = {
    asset: { version: '2.0', generator: 'avatar retarget-ual.mjs (Quaternius UAL, CC0)' },
    extensionsUsed: ['VRMC_vrm_animation'],
    scene: 0,
    scenes: [{ nodes: [nodeOf.hips] }],
    nodes,
    animations: [{ name: 'animation', channels, samplers }],
    accessors,
    bufferViews,
    buffers: [{ byteLength }],
    extensions: {
      VRMC_vrm_animation: {
        specVersion: '1.0',
        humanoid: { humanBones: Object.fromEntries(bones.map((bone) => [bone, { node: nodeOf[bone] }])) },
      },
    },
  };

  const pad = (b, fill) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), fill)]) : b);
  const jsonChunk = pad(Buffer.from(JSON.stringify(json)), 0x20);
  const binChunk = pad(Buffer.concat(chunks), 0);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length, 8);
  const chunkHeader = (length, type) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(length, 0);
    h.writeUInt32LE(type, 4);
    return h;
  };
  return Buffer.concat([header, chunkHeader(jsonChunk.length, 0x4e4f534a), jsonChunk, chunkHeader(binChunk.length, 0x004e4942), binChunk]);
}

// ------------------------------------------------------------------- main

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('retarget-ual.mjs')) {
  const args = process.argv.slice(2);
  const manifestAt = args.indexOf('--manifest');
  const manifest = manifestAt >= 0 ? args.splice(manifestAt, 2)[1] : null;
  const [source, outDir, ...pairs] = args;
  if (!source || !outDir || pairs.length === 0) {
    console.error(
      'usage: node scripts/retarget-ual.mjs <UAL1_Standard.glb> <outDir> Clip_Name=file-name ... [--manifest clips.js]',
    );
    process.exit(1);
  }
  const glb = readGlb(source);
  fs.mkdirSync(outDir, { recursive: true });
  const summary = {};
  for (const pair of pairs) {
    const [clip, name] = pair.split('=');
    const result = retargetClip(glb, clip);
    const file = path.join(outDir, `${name}.vrma`);
    fs.writeFileSync(file, buildVrma(result));
    summary[name] = {
      clip,
      duration: +result.duration.toFixed(3),
      groundSpeed: +result.groundSpeed.toFixed(3),
    };
    console.log(
      `${clip} → ${file} (${result.duration.toFixed(2)} s, ground speed ${result.groundSpeed.toFixed(3)} hips heights/s)`,
    );
  }
  if (manifest) {
    const body = JSON.stringify(summary, null, 2);
    fs.writeFileSync(
      manifest,
      `// Written by avatar/scripts/retarget-ual.mjs: do not edit by hand.\n` +
        `// duration in seconds; groundSpeed in hips heights per second (0 = does not step).\n` +
        `export const ualClipInfo = ${body};\n`,
    );
  }
}
