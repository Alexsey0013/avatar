import { useCallback, useRef } from 'react';

const MIN_INTERVAL = 2;
const MAX_INTERVAL = 6;
const DURATION = 0.24;

function nextInterval() {
  return MIN_INTERVAL + Math.random() * (MAX_INTERVAL - MIN_INTERVAL);
}

/**
 * The returned step takes the emotion on the face (0…1): a VRM 0.x smile
 * usually shuts the eyes by itself and has no way to say so, and a blink on
 * top would push the lids through the cheeks. VRM 1.0 models declare it
 * (`overrideBlink`), and three-vrm honours that on its own.
 *
 * @param {import('@pixiv/three-vrm').VRM | null} vrm
 */
export function useBlink(vrm) {
  const next = useRef(nextInterval());
  const progress = useRef(0);

  return useCallback(
    (delta, emotion = 0) => {
      const manager = vrm?.expressionManager;
      if (!manager) return;

      const room = vrm.meta?.metaVersion === '0' ? 1 - emotion : 1;

      if (progress.current > 0) {
        progress.current += delta / DURATION;
        if (progress.current >= 1) {
          progress.current = 0;
          next.current = nextInterval();
          manager.setValue('blink', 0);
        } else {
          manager.setValue('blink', Math.sin(progress.current * Math.PI) * room);
        }
        return;
      }

      next.current -= delta;
      if (next.current <= 0) progress.current = Number.EPSILON;
    },
    [vrm],
  );
}
