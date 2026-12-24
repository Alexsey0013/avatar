import { EMOTION_IDS } from '../config/expressions.js';

/** Time constants, seconds: a face lights up faster than it settles. */
const RISE = 0.12;
const FALL = 0.3;
const SPEECH = 0.18;
/** Below this the emotion is invisible and counts as gone. */
const GONE = 0.004;
/**
 * How much of an emotion stays while the lips move. The mouth shapes of the
 * two add up, so a full smile on top of an open "aa" tears the mouth apart.
 */
export const SPEECH_SHARE = 0.5;

/**
 * Which expression of this model plays each emotion. VRM 1.0 has presets for
 * all five; VRM 0.x has no surprise, and authors add it as a custom one under
 * their own spelling, hence the case-insensitive match.
 *
 * @param {string[]} names Expression names the model has.
 * @returns {Partial<Record<import('../config/expressions.js').EmotionId, string>>}
 */
export function mapEmotions(names) {
  const map = {};
  for (const id of EMOTION_IDS) {
    const name = names.includes(id) ? id : names.find((entry) => entry.toLowerCase() === id);
    if (name) map[id] = name;
  }
  return map;
}

/**
 * The emotion on the face over time: fades in, holds, fades back out, and
 * crossfades when another one arrives meanwhile. No three.js in here, so
 * `node --test` can step it.
 */
export function createFaceEmotion() {
  const weights = Object.fromEntries(EMOTION_IDS.map((id) => [id, 0]));
  let current = null;
  let left = 0;
  let peak = 1;
  let share = 1;

  return {
    /** @param {{ expression: string, seconds: number, intensity: number }} request */
    show({ expression, seconds, intensity }) {
      current = EMOTION_IDS.includes(expression) ? expression : null;
      left = current ? seconds : 0;
      peak = intensity;
    },

    /** A new model starts with a plain face. */
    reset() {
      current = null;
      left = 0;
      share = 1;
      for (const id of EMOTION_IDS) weights[id] = 0;
    },

    /**
     * @param {number} delta Seconds.
     * @param {boolean} talking
     * @returns {{ weights: Record<string, number>, total: number, ended: boolean }}
     *   `ended` is true on the one step where the hold runs out.
     */
    update(delta, talking) {
      let ended = false;
      if (current) {
        left -= delta;
        if (left <= 0) {
          current = null;
          ended = true;
        }
      }

      share += ((talking ? SPEECH_SHARE : 1) - share) * (1 - Math.exp(-delta / SPEECH));

      let total = 0;
      const shown = {};
      for (const id of EMOTION_IDS) {
        const target = id === current ? peak : 0;
        const time = target > weights[id] ? RISE : FALL;
        weights[id] += (target - weights[id]) * (1 - Math.exp(-delta / time));
        if (target === 0 && weights[id] < GONE) weights[id] = 0;
        shown[id] = weights[id] * share;
        total += shown[id];
      }
      return { weights: shown, total: Math.min(1, total), ended };
    },
  };
}
