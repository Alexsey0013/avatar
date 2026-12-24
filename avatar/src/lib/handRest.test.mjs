import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { bendElbow, createHandRest, restHeight, softMax } from './handRest.js';

const near = (actual, expected, slack = 1e-3) => assert.ok(Math.abs(actual - expected) < slack, `${actual} is not ${expected}`);

test('softMax: the larger one, rounded only near the corner', () => {
  assert.equal(softMax(0.3, 0.1, 0.02), 0.3);
  assert.equal(softMax(0.1, 0.3, 0.02), 0.3);
  near(softMax(0.1, 0.1, 0.02), 0.105, 1e-9);
});

test('the elbow keeps bone lengths and its side, and a far target is pulled into reach', () => {
  const shoulder = new THREE.Vector3(0, 1, 0);
  const elbow = new THREE.Vector3(0.1, 0.75, -0.05);
  const wrist = new THREE.Vector3(0.05, 0.55, 0.1);
  const [upper, lower] = [shoulder.distanceTo(elbow), elbow.distanceTo(wrist)];
  for (const target of [new THREE.Vector3(0.05, 0.65, 0.2), new THREE.Vector3(0, 0, 3)]) {
    const bent = bendElbow(shoulder, elbow, wrist, target);
    near(shoulder.distanceTo(bent), upper);
    near(bent.distanceTo(target), lower);
    assert.ok(bent.x > 0);
  }
});

test('the hand lies on what is under it, and on nothing where there is nothing', () => {
  const surface = [];
  for (let x = -5; x <= 5; x += 1) for (let y = -20; y <= 0; y += 1) surface.push([x / 100, y / 100, 0.08]);
  const hand = [[0, 0, -0.02], [0, -0.05, -0.02], [0.01, -0.08, -0.02]];
  near(restHeight(surface, hand, 0, -0.1), 0.103);
  assert.equal(restHeight(surface, hand, 1, 0), -Infinity);
});

/** A figure of bones with one mesh: a flat thigh top and a flat hand on each side. */
function figure() {
  const root = new THREE.Group();
  const bones = {};
  const bone = (name, parent, x, y, z = 0) => {
    bones[name] = new THREE.Bone();
    bones[name].position.set(x, y, z);
    (bones[parent] ?? root).add(bones[name]);
  };
  bone('hips', null, 0, 1);
  for (const [side, s] of [['left', 1], ['right', -1]]) {
    bone(`${side}UpperLeg`, 'hips', s * 0.1, 0);
    bone(`${side}LowerLeg`, `${side}UpperLeg`, 0, -0.45);
    bone(`${side}UpperArm`, 'hips', s * 0.15, 0.4);
    bone(`${side}LowerArm`, `${side}UpperArm`, 0, -0.25, -0.05);
    bone(`${side}Hand`, `${side}LowerArm`, 0, -0.1, 0.2);
  }
  root.updateMatrixWorld(true);
  const list = Object.values(bones);
  const names = Object.keys(bones);
  const [position, skinIndex, skinWeight] = [[], [], []];
  const patch = (name, x0, y0, z0, w, h) => {
    for (let i = 0; i <= 10; i += 1) for (let j = 0; j <= 40; j += 1) {
      const p = bones[name].localToWorld(new THREE.Vector3(x0 + (w * i) / 10, y0 + (h * j) / 40, z0));
      position.push(p.x, p.y, p.z);
      skinIndex.push(names.indexOf(name), 0, 0, 0);
      skinWeight.push(1, 0, 0, 0);
    }
  };
  for (const side of ['left', 'right']) {
    patch(`${side}UpperLeg`, -0.08, -0.45, 0.09, 0.16, 0.45);
    patch(`${side}Hand`, -0.03, 0, 0.02, 0.06, 0.1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  const mesh = new THREE.SkinnedMesh(geometry);
  root.add(mesh);
  mesh.bind(new THREE.Skeleton(list));
  const vrm = {
    scene: root,
    meta: { metaVersion: '1' },
    humanoid: {
      humanBones: Object.fromEntries(names.map((name) => [name, { node: bones[name] }])),
      getNormalizedBoneNode: (name) => bones[name] ?? null,
      update() {},
    },
  };
  return { vrm, bones };
}

test('seated: the wrist comes up onto the thigh; standing or another clip: the arm is untouched', () => {
  const { vrm, bones } = figure();
  const s = Math.SQRT1_2;
  const seat = new Map([['leftUpperLeg', { values: [-s, 0, 0, s] }], ['rightUpperLeg', { values: [-s, 0, 0, s] }]]);
  const rest = createHandRest(vrm);
  rest.measure(seat);
  near(bones.leftUpperLeg.quaternion.w, 1, 1e-9); // the measurement leaves the pose alone

  const height = () => {
    vrm.scene.updateMatrixWorld(true);
    return bones.leftUpperLeg.worldToLocal(bones.leftHand.getWorldPosition(new THREE.Vector3())).z;
  };
  const arm = bones.leftUpperArm.quaternion.clone();
  rest.update(1, true);
  assert.ok(bones.leftUpperArm.quaternion.equals(arm));

  for (const side of ['left', 'right']) bones[`${side}UpperLeg`].quaternion.set(-s, 0, 0, s);
  const before = height();
  rest.update(1, true);
  assert.ok(before < 0.08);
  assert.ok(height() > 0.069 && height() < 0.09, `${height()}`);

  // Frame after frame it is the same correction, not one on top of another.
  const settled = bones.leftUpperArm.quaternion.clone();
  rest.release();
  assert.ok(bones.leftUpperArm.quaternion.equals(arm));
  rest.update(1, true);
  near(bones.leftUpperArm.quaternion.angleTo(settled), 0);

  rest.release();
  rest.update(1, false);
  assert.ok(bones.leftUpperArm.quaternion.equals(arm));
});
