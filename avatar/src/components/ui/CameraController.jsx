import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useThree, useFrame } from '@react-three/fiber';
import { WALK_VIEW_HEIGHT } from '../../lib/walk';

const _userPos = new THREE.Vector3();
const _userLook = new THREE.Vector3();
const _look = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _feet = new THREE.Vector3();

/** Wider virtual frame for the lens shift, in canvas widths. */
const SHIFT_FRAME = 4;

/**
 * Points the camera from the user's camera settings, or, in walk mode, frames
 * the whole figure standing on the taskbar edge and shifts the picture to
 * wherever the avatar is along the strip. The shift is a lens shift
 * (setViewOffset), not a turn, so the avatar looks the same at the screen
 * edges as in the middle. The user's own camera settings are not changed.
 *
 * @param {{ cameraState: { position: number[], lookAt: number[], fov: number },
 *   feet?: number[],
 *   walkRef?: React.MutableRefObject<import('../../hooks/useWalkMode').WalkState> | null,
 *   extraBottom?: number }} props
 *   feet: where the avatar stands (its framing position)
 *   extraBottom: CSS px of the canvas below the framed picture; drawn only
 *     while the avatar sits on the taskbar, for its legs to hang there
 */
export function CameraController({ cameraState, feet = [0, 0, 0], walkRef = null, extraBottom = 0 }) {
  const { camera, gl, size } = useThree();
  const framed = useRef('');

  useEffect(() => {
    camera.fov = cameraState.fov;
    camera.updateProjectionMatrix();
  }, [camera, cameraState]);

  useFrame(() => {
    _userPos.fromArray(cameraState.position);
    _userLook.fromArray(cameraState.lookAt);
    const walk = walkRef?.current;
    const strip = walk?.active ? walk.strip : null;

    if (!strip || size.height <= 0) {
      // The user's framing is for the picture above `extraBottom`; the rest of
      // the canvas continues it downwards without changing it.
      const height = size.height - extraBottom;
      const showAll = extraBottom <= 0 || height <= 0 || Boolean(walk?.seatShown);
      const key = `${size.width}x${size.height}-${extraBottom}-${showAll}`;
      if (framed.current !== key) {
        framed.current = key;
        if (height > 0) {
          camera.aspect = size.width / height;
          camera.setViewOffset(size.width, height, 0, 0, size.width, size.height);
        }
        gl.setScissorTest(false);
        gl.clear();
        if (!showAll) {
          gl.setScissor(0, extraBottom, size.width, height);
          gl.setScissorTest(true);
        }
      }
      camera.position.copy(_userPos);
      camera.lookAt(_userLook);
      return;
    }

    // WALK_VIEW_HEIGHT metres fill the window from its top to the taskbar.
    const pxPerMeter = strip.floor / WALK_VIEW_HEIGHT;
    walk.pxPerMeter = pxPerMeter;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const distance = size.height / pxPerMeter / 2 / tanHalf;
    // Feet on the floor line: that many clip-space units below the centre.
    const feetNdc = 1 - (2 * strip.floor) / size.height;
    _look.set(feet[0], feet[1] - feetNdc * distance * tanHalf, feet[2]);
    _dir.copy(_userPos).sub(_userLook);
    if (_dir.lengthSq() < 1e-8) _dir.set(0, 0, 1);
    camera.position.copy(_look).addScaledVector(_dir.normalize(), distance);
    camera.lookAt(_look);
    // The camera looks a little down: put the feet exactly on the line.
    camera.updateMatrixWorld();
    _feet.fromArray(feet).project(camera);
    const lift = (_feet.y - feetNdc) * distance * tanHalf;
    camera.position.y += lift;
    _look.y += lift;
    camera.lookAt(_look);

    const fullWidth = size.width * SHIFT_FRAME;
    camera.aspect = fullWidth / size.height;
    camera.setViewOffset(fullWidth, size.height, fullWidth / 2 - walk.x, 0, size.width, size.height);
    if (framed.current !== '') {
      framed.current = '';
      gl.setScissorTest(false);
    }
  });

  return null;
}
