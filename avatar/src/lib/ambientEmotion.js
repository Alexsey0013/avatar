/**
 * Faces the avatar makes by itself: in walk mode and in the Default sequence.
 * A gesture gets a face that suits it, right as it starts; a long clip
 * (walking, sitting, standing…) gets one now and then. An emotion somebody
 * asked for always wins: hold() keeps these quiet meanwhile.
 *
 * Pure: no three.js, no DOM, so `node --test` can step it.
 */

/** How long a face stays, seconds. */
const HOLD = [3, 5.5];
const INTENSITY = [0.75, 1];
/** A gesture's face comes just after the gesture starts. */
const GESTURE_DELAY = [0.3, 0.8];
/** Not every gesture: always smiling on cue looks like clockwork. */
const GESTURE_CHANCE = 0.85;

const often = [8, 18];
const sometimes = [15, 35];
const rarely = [30, 70];

/** `faces` are weights; `every` marks a long clip, without it it is a gesture. */
const MOODS = {
  'vrma-01': { faces: { happy: 3, relaxed: 2, surprised: 1 } },
  'vrma-02': { faces: { happy: 1 } },
  'vrma-03': { faces: { happy: 4, relaxed: 1 } },
  'vrma-04': { faces: { happy: 2, angry: 2, surprised: 1 } },
  'vrma-05': { faces: { happy: 3, surprised: 1 } },
  'vrma-06': { faces: { relaxed: 3, happy: 2 } },
  'vrma-07': { faces: { surprised: 2, happy: 2, sad: 1 } },

  'ual-walk': { every: sometimes, faces: { happy: 4, relaxed: 4, surprised: 1 } },
  'ual-walk-formal': { every: sometimes, faces: { relaxed: 4, happy: 2 } },
  'ual-jog': { every: often, faces: { happy: 3, surprised: 1 } },
  'ual-idle': { every: sometimes, faces: { relaxed: 4, happy: 3, surprised: 2, sad: 1 } },
  'ual-idle-talking': { every: sometimes, faces: { happy: 3, relaxed: 2 } },
  'ual-sitting-idle': { every: rarely, faces: { relaxed: 5, happy: 3, surprised: 1, sad: 1 } },
  'ual-sitting-talking': { every: sometimes, faces: { happy: 3, relaxed: 2 } },
  'ual-crouch-idle': { every: sometimes, faces: { surprised: 3, relaxed: 2, sad: 1 } },
  'ual-fixing-kneeling': { every: sometimes, faces: { relaxed: 3, surprised: 2, angry: 1, happy: 1 } },
  'ual-dance': { every: often, faces: { happy: 5, relaxed: 1, surprised: 1 } },

  'ual-spell-shoot': { faces: { angry: 3, surprised: 1, happy: 1 } },
  'ual-pickup': { faces: { surprised: 2, happy: 2 } },
  'ual-interact': { faces: { surprised: 2, relaxed: 2, happy: 1 } },
  'ual-jump-start': { faces: { happy: 3, surprised: 2 } },
  'ual-roll': { faces: { happy: 2, surprised: 2 } },
};

/** @param {{ random?: () => number }} [options] */
export function createAmbientEmotion({ random = Math.random } = {}) {
  const between = ([a, b]) => a + (b - a) * random();

  let key = null;
  let wait = Infinity;
  let quiet = 0;
  let last = null;

  /** Weighted pick among what the model can do; no face twice in a row if there is a choice. */
  function pickFace(faces, supported) {
    let options = Object.entries(faces).filter(([id]) => supported.includes(id));
    if (options.length > 1) options = options.filter(([id]) => id !== last);
    if (options.length === 0) return null;
    let roll = random() * options.reduce((sum, [, weight]) => sum + weight, 0);
    for (const [id, weight] of options) {
      roll -= weight;
      if (roll <= 0) return id;
    }
    return options[options.length - 1][0];
  }

  return {
    /** Somebody set the face: stay out of it for this long. */
    hold(seconds) {
      quiet = Math.max(quiet, seconds);
    },

    /**
     * @param {number} dt seconds
     * @param {{ clipId: string, key?: unknown } | null} clip What is playing, null
     *   when faces are not wanted. A new `key` means it has started again.
     * @param {string[]} supported Emotions the model has.
     * @returns {{ expression: string, seconds: number, intensity: number } | null}
     *   A face to put on now.
     */
    update(dt, clip, supported) {
      quiet = Math.max(0, quiet - dt);
      const mood = clip ? MOODS[clip.clipId] : null;
      const nextKey = mood ? `${clip.clipId}:${clip.key ?? ''}` : null;

      if (nextKey !== key) {
        key = nextKey;
        if (!mood) wait = Infinity;
        else if (mood.every) wait = between(mood.every);
        else wait = random() < GESTURE_CHANCE ? between(GESTURE_DELAY) : Infinity;
      }
      if (!mood) return null;

      wait -= dt;
      if (wait > 0) return null;
      wait = mood.every ? between(mood.every) : Infinity;
      if (quiet > 0) return null;

      const expression = pickFace(mood.faces, supported);
      if (!expression) return null;
      last = expression;
      return { expression, seconds: between(HOLD), intensity: between(INTENSITY) };
    },
  };
}

/** The clips that come with a face, for the test that checks they all exist. */
export const MOOD_CLIPS = Object.keys(MOODS);
export const MOOD_FACES = Object.values(MOODS).map((mood) => mood.faces);
