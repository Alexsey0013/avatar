/**
 * The face emotions the stage can show. Free of asset imports: the main process
 * loads this through src/lib/stageCommands.js, and so does `node --test`.
 */

/** @typedef {'happy' | 'angry' | 'sad' | 'relaxed' | 'surprised'} EmotionId */

/** @type {readonly { id: EmotionId, label: string }[]} */
export const EMOTIONS = Object.freeze([
  { id: 'happy', label: 'Happy' },
  { id: 'relaxed', label: 'Relaxed' },
  { id: 'surprised', label: 'Surprised' },
  { id: 'sad', label: 'Sad' },
  { id: 'angry', label: 'Angry' },
]);

/** Asking for this one clears whatever emotion is showing. */
export const NEUTRAL_EXPRESSION = 'neutral';

/** @type {readonly EmotionId[]} */
export const EMOTION_IDS = Object.freeze(EMOTIONS.map((entry) => entry.id));

export const DEFAULT_EMOTION_SECONDS = 4;
export const MIN_EMOTION_SECONDS = 0.5;
// Bounded so a caller that goes away cannot leave the face stuck.
export const MAX_EMOTION_SECONDS = 600;
