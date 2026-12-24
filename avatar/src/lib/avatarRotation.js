/** How often "Change automatically" puts another avatar on stage. */
export const AVATAR_ROTATION_MS = 30 * 60 * 1000;

/**
 * A random avatar other than the one on stage.
 *
 * @param {string[]} avatarIds What the picker offers.
 * @param {string | null} currentId
 * @param {() => number} [random] 0 ≤ n < 1
 * @returns {string | null} null when there is nothing to change to.
 */
export function pickNextAvatar(avatarIds, currentId, random = Math.random) {
  if (avatarIds.length < 2) return null;
  const others = avatarIds.filter((id) => id !== currentId);
  return others[Math.floor(random() * others.length)] ?? null;
}
