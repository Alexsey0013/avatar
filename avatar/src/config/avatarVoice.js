/** Ready-made phrases: on by default, but silent until a folder is chosen. */
export const defaultAvatarVoiceVolume = 0.7;

/** @typedef {{ enabled: boolean, volume: number }} AvatarVoiceSettings */

/** @returns {AvatarVoiceSettings} */
export function createDefaultAvatarVoice() {
  return { enabled: true, volume: defaultAvatarVoiceVolume };
}

/**
 * @param {unknown} raw
 * @returns {AvatarVoiceSettings}
 */
export function normalizeAvatarVoice(raw) {
  const data = raw && typeof raw === 'object' ? /** @type {Record<string, unknown>} */ (raw) : {};
  const volume = data.volume;
  return {
    enabled: data.enabled !== false,
    volume:
      typeof volume === 'number' && Number.isFinite(volume)
        ? Math.min(1, Math.max(0, volume))
        : defaultAvatarVoiceVolume,
  };
}
