import { useEffect, useRef } from 'react';
import { AVATAR_ROTATION_MS, pickNextAvatar } from '../lib/avatarRotation';

/**
 * Puts a random other avatar on stage every AVATAR_ROTATION_MS while enabled.
 * Any change of avatar, by hand included, starts the wait over, so a fresh
 * pick always gets its full time.
 *
 * @param {Object} args
 * @param {boolean} args.enabled
 * @param {string[]} args.avatarIds
 * @param {string | null} args.currentId null while a VRoid Hub character is on.
 * @param {(avatarId: string) => void} args.onChange
 */
export function useAvatarRotation({ enabled, avatarIds, currentId, onChange }) {
  const latestRef = useRef({ avatarIds, onChange });
  useEffect(() => {
    latestRef.current = { avatarIds, onChange };
  }, [avatarIds, onChange]);

  const running = enabled && avatarIds.length > 1;
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => {
      const nextId = pickNextAvatar(latestRef.current.avatarIds, currentId);
      if (nextId) latestRef.current.onChange(nextId);
    }, AVATAR_ROTATION_MS);
    return () => window.clearInterval(timer);
  }, [running, currentId]);
}
