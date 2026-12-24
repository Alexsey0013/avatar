import { useCallback, useEffect, useRef } from 'react';
import { NEUTRAL_EXPRESSION } from '../config/expressions';
import { createAmbientEmotion } from '../lib/ambientEmotion';
import { createFaceEmotion, mapEmotions } from '../lib/faceEmotion';

/** After an asked-for emotion ends, or the face is cleared, make no faces of its own for a bit. */
const QUIET_AFTER = 4;
const QUIET_AFTER_NEUTRAL = 30;

/**
 * Plays the requested emotion on the model's face.
 *
 * @param {import('@pixiv/three-vrm').VRM | null} vrm
 * @param {{ expression: string, seconds: number, intensity: number, token: number } | null} request
 * @param {() => void} [onEnd] The hold ran out by itself.
 * @returns {(delta: number, talking: boolean, clip: { clipId: string, key?: unknown } | null) => number}
 *   Step per frame. `clip` is what to make spontaneous faces for (see
 *   lib/ambientEmotion), or null. Returns how much of an emotion is on the face, 0…1.
 */
export function useFaceEmotion(vrm, request, onEnd) {
  const face = useRef(null);
  if (!face.current) face.current = createFaceEmotion();
  const ambient = useRef(null);
  if (!ambient.current) ambient.current = createAmbientEmotion();
  // Whether the face now on was asked for: only then does its end get reported.
  const requested = useRef(false);
  const names = useRef({});
  // Expression weights are only written while an emotion is on: an animation
  // clip may carry a face of its own, and a constant 0 here would wipe it.
  const written = useRef(false);
  const lastToken = useRef(request?.token ?? 0);

  useEffect(() => {
    names.current = mapEmotions(Object.keys(vrm?.expressionManager?.expressionMap ?? {}));
    written.current = false;
    face.current.reset();
    requested.current = false;
  }, [vrm]);

  useEffect(() => {
    // Keyed by token, not by object: the same emotion twice in a row restarts it.
    if (!request || request.token === lastToken.current) return;
    lastToken.current = request.token;
    face.current.show(request);
    requested.current = true;
    ambient.current.hold(
      request.expression === NEUTRAL_EXPRESSION ? QUIET_AFTER_NEUTRAL : request.seconds + QUIET_AFTER,
    );
  }, [request]);

  return useCallback(
    (delta, talking, clip) => {
      const manager = vrm?.expressionManager;
      if (!manager) return 0;

      const own = ambient.current.update(delta, clip, Object.keys(names.current));
      if (own) {
        face.current.show(own);
        requested.current = false;
      }

      const { weights, total, ended } = face.current.update(delta, talking);
      if (total > 0 || written.current) {
        for (const [id, name] of Object.entries(names.current)) manager.setValue(name, weights[id]);
        written.current = total > 0;
      }
      if (ended && requested.current) onEnd?.();
      return total;
    },
    [vrm, onEnd],
  );
}
