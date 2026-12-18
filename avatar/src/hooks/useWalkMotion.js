import { useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import {
  FIGURE_HALF_WIDTH,
  SEAT_DROP_HIPS,
  TURN_SPEED,
  approachAngle,
  pointerOverFigure,
  walkForward,
  walkPixelsPerSecond,
} from '../lib/walk';

const _camRight = new THREE.Vector3();
const _toCamera = new THREE.Vector3();
const _origin = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _parentQuat = new THREE.Quaternion();
const _scale = new THREE.Vector3();

/**
 * Walk mode, every frame: asks the behaviour what to do, moves the avatar
 * along the strip at the speed its feet go, turns it, sits it on the taskbar
 * edge, and moves the page's stage (bar, menus) along with it.
 *
 * @param {import('@pixiv/three-vrm').VRM | null} vrm
 * @param {React.RefObject<THREE.Group>} yawGroupRef group between the user's framing and vrm.scene
 * @param {React.MutableRefObject<import('./useWalkMode').WalkState> | null} walkRef
 */
export function useWalkMotion(vrm, yawGroupRef, walkRef) {
  const { camera } = useThree();
  const yaw = useRef(0);
  const lastClip = useRef(null);

  useFrame((_, delta) => {
    const yawGroup = yawGroupRef.current;
    if (!vrm || !yawGroup) return;
    const walk = walkRef?.current;
    const active = Boolean(walk?.active && walk.strip && walk.pxPerMeter > 0);

    let targetYaw = 0;
    let drop = 0;
    if (active) {
      vrm.scene.getWorldScale(_scale);
      const hipsHeight = (vrm.humanoid?.normalizedRestPose?.hips?.position?.[1] ?? 0.9) * _scale.y;
      const { strip, pxPerMeter } = walk;
      const margin = FIGURE_HALF_WIDTH * pxPerMeter;
      const minX = margin;
      const maxX = Math.max(margin, strip.width - margin);
      const dir = walk.behavior.getDir();

      const seatedPx = walk.lastSeat * SEAT_DROP_HIPS * hipsHeight * pxPerMeter;
      const hovered = pointerOverFigure(walk.pointer, { x: walk.x, floor: strip.floor, pxPerMeter, drop: seatedPx });
      const frame = walk.behavior.update(Math.min(delta, 0.1), {
        held: walk.held || hovered || walk.drag != null,
        talking: walk.talking,
        atEdge: (dir < 0 && walk.x <= minX) || (dir > 0 && walk.x >= maxX),
      });

      if (walk.drag) {
        walk.x = walk.drag.fromX + walk.drag.dx;
      } else if (frame.moving) {
        walk.x += frame.dir * walkPixelsPerSecond(frame.groundSpeed, hipsHeight, pxPerMeter) * Math.min(delta, 0.1);
      }
      walk.x = Math.min(Math.max(walk.x, minX), maxX);

      if (frame.clipId !== lastClip.current) {
        lastClip.current = frame.clipId;
        walk.onClip(frame.clipId);
      }

      if (frame.faceWalk && yawGroup.parent) {
        yawGroup.getWorldPosition(_origin);
        _camRight.setFromMatrixColumn(camera.matrixWorld, 0);
        _toCamera.copy(camera.position).sub(_origin);
        const f = walkForward({ x: _camRight.x, z: _camRight.z }, { x: _toCamera.x, z: _toCamera.z }, frame.dir);
        // Into the wrapper's space: the user may have turned the avatar.
        yawGroup.parent.getWorldQuaternion(_parentQuat).invert();
        _forward.set(f.x, 0, f.z).applyQuaternion(_parentQuat);
        targetYaw = Math.atan2(_forward.x, _forward.z);
      }
      walk.lastSeat = frame.seat;
      drop = (frame.seat * SEAT_DROP_HIPS * hipsHeight) / (_scale.y || 1);

      // The stage (glass bar, menus, drawer) goes where the avatar is; the
      // canvas inside it is held still over the whole window.
      const { layout } = walk;
      if (layout) {
        const shift = walk.x - layout.stageCenter0;
        layout.stage.style.transform = `translate3d(${shift}px, ${layout.stageDrop}px, 0)`;
        layout.wrapper.style.transform = `translate3d(${-(layout.shellLeft0 + shift)}px, ${-(layout.shellTop0 + layout.stageDrop)}px, 0)`;
      }
    } else if (lastClip.current) {
      lastClip.current = null;
    }

    if (yaw.current !== targetYaw) {
      yaw.current = approachAngle(yaw.current, targetYaw, TURN_SPEED * delta);
      yawGroup.rotation.y = yaw.current;
    }
    if (yawGroup.position.y !== -drop) yawGroup.position.y = -drop;
  });
}
