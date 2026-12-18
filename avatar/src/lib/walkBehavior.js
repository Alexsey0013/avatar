/**
 * What the avatar does in walk mode, second by second: walk for a minute or
 * two (with short stops), then one other thing for a good while (sit on the
 * taskbar edge ~20 min, dance ~2 min, kneel, crouch, cast spells…), then
 * walk again. While it talks it stands
 * (or keeps sitting) in a talking pose and now and then gestures.
 *
 * Pure: the page calls update() every frame and gets the clip to play,
 * whether to move and where to face. No three.js, no DOM.
 */
import { ualClipById } from '../config/ualClips.js';

/** Seconds of walking before doing something else. */
export const WALK_BUDGET = [60, 120];
const LEG_SECONDS = [6, 15];
const JOG_LEG_SECONDS = [3, 6];
const PAUSE_SECONDS = [2, 5];
const EDGE_PAUSE_SECONDS = 1.2;
const TURN_CHANCE = 0.35;
/** Things to do between walks: how many in a row. */
const ACTIVITIES_IN_A_ROW = [1, 1];

/** Gestures from the built-in VRoid pack, played for a few seconds while talking. */
export const TALK_GESTURES = ['vrma-02', 'vrma-03', 'vrma-06'];
const GESTURE_SECONDS = [3.5, 5.5];
const GESTURE_EVERY = [8, 15];

const LOCOMOTION = [
  { clip: 'ual-walk', weight: 75, leg: LEG_SECONDS },
  { clip: 'ual-walk-formal', weight: 22, leg: LEG_SECONDS },
  { clip: 'ual-jog', weight: 3, leg: JOG_LEG_SECONDS },
];

const MIN = 60;
const once = (clip, extra = {}) => ({
  clip,
  seconds: ualClipById[clip].duration,
  ...extra,
});
const loop = (clip, seconds, extra = {}) => ({ clip, seconds, ...extra });

/** A short move done a few times with rests between, for about `total` seconds. */
function repeat(between, total, move, rest = null) {
  const steps = [];
  let left = between(total);
  while (left > 0) {
    const part = move().map((s) => ({ ...s, seconds: between(s.seconds) }));
    if (rest) part.push(loop('ual-idle', between(rest)));
    steps.push(...part);
    left -= part.reduce((sum, s) => sum + s.seconds, 0);
  }
  return steps;
}

/**
 * Each activity is a list of steps, `steps(between)` with `between([a, b])`
 * a random number in that range. `seat` is how far the avatar has sat down
 * on the taskbar edge at the end of the step (0 standing, 1 seated); it moves
 * there over the step. `talk` is the clip to use if it talks during the step.
 * `weight` is how often it is picked; the minutes are how long it lasts.
 */
export const ACTIVITIES = {
  // ~20 minutes on the taskbar edge.
  sit: {
    weight: 3,
    steps: () => [
      once('ual-sitting-enter', { seat: 1 }),
      loop('ual-sitting-idle', [17 * MIN, 23 * MIN], {
        seat: 1,
        talk: 'ual-sitting-talking',
      }),
      once('ual-sitting-exit', { seat: 0 }),
    ],
  },
  // ~2 minutes.
  dance: {
    weight: 2,
    steps: () => [loop('ual-dance', [1.5 * MIN, 2.5 * MIN])],
  },
  // 3–6 minutes kneeling, "fixing" something.
  kneel: {
    weight: 2,
    steps: () => [loop('ual-fixing-kneeling', [3 * MIN, 6 * MIN])],
  },
  // 1–3 minutes crouching.
  crouch: {
    weight: 1.5,
    steps: () => [loop('ual-crouch-idle', [1 * MIN, 3 * MIN])],
  },
  // 3–8 minutes just standing.
  idle: { weight: 2.5, steps: () => [loop('ual-idle', [3 * MIN, 8 * MIN])] },
  // ~1 minute of spells.
  spell: {
    weight: 1,
    steps: (between) => [
      once('ual-spell-enter'),
      ...repeat(between, [45, 75], () => [loop('ual-spell-idle', [1.5, 3]), once('ual-spell-shoot')]),
      once('ual-spell-exit'),
    ],
  },
  // ~1 minute picking things up / pressing buttons, with rests.
  pickup: {
    weight: 1,
    steps: (between) => repeat(between, [40, 80], () => [once('ual-pickup')], [5, 12]),
  },
  interact: {
    weight: 1,
    steps: (between) => repeat(between, [40, 80], () => [once('ual-interact')], [5, 12]),
  },
  // ~30 s of jumps.
  jump: {
    weight: 0.7,
    steps: (between) =>
      repeat(
        between,
        [20, 40],
        () => [once('ual-jump-start'), loop('ual-jump-loop', [0.25, 0.4]), once('ual-jump-land')],
        [3, 6],
      ),
  },
  // A couple of rolls.
  roll: {
    weight: 0.5,
    steps: (between) => repeat(between, [10, 20], () => [once('ual-roll')], [3, 6]),
  },
};

const IDLE = 'ual-idle';
const TALK = 'ual-idle-talking';

/**
 * @param {{ random?: () => number }} [options]
 */
export function createWalkBehavior({ random = Math.random } = {}) {
  const between = (range) => (Array.isArray(range) ? range[0] + (range[1] - range[0]) * random() : range);
  const pick = (items) => {
    const total = items.reduce((sum, item) => sum + item.weight, 0);
    let roll = random() * total;
    for (const item of items) {
      roll -= item.weight;
      if (roll <= 0) return item;
    }
    return items[items.length - 1];
  };

  let dir = 1;
  let seat = 0;
  /** @type {{ clip: string, left: number, total: number, moving: boolean, seatFrom: number, seatTo: number, talk?: string }[]} */
  let queue = [];
  let walkBudget = 0;
  let lastActivity = null;
  let nextGestureIn = between(GESTURE_EVERY);
  let gesture = null;

  const step = (clip, seconds, extra = {}) => {
    const total = between(seconds);
    return {
      clip,
      left: total,
      total,
      moving: false,
      seatFrom: seat,
      seatTo: seat,
      ...extra,
    };
  };

  function planWalk() {
    walkBudget = between(WALK_BUDGET);
    queue = [];
    planLeg();
  }

  function planLeg() {
    const kind = pick(LOCOMOTION);
    queue.push(step(kind.clip, kind.leg, { moving: true }));
    queue.push(step(IDLE, PAUSE_SECONDS, { pause: true }));
  }

  function planActivities() {
    const count = Math.round(between(ACTIVITIES_IN_A_ROW));
    queue = [];
    for (let i = 0; i < count; i++) {
      const options = Object.entries(ACTIVITIES)
        .filter(([id]) => id !== lastActivity)
        .map(([id, a]) => ({ id, weight: a.weight, steps: a.steps }));
      const chosen = pick(options);
      lastActivity = chosen.id;
      let seatNow = seat;
      for (const s of chosen.steps(between)) {
        const seatTo = s.seat ?? seatNow;
        queue.push(step(s.clip, s.seconds, { seatFrom: seatNow, seatTo, talk: s.talk }));
        seatNow = seatTo;
      }
    }
  }

  function advance() {
    const done = queue.shift();
    if (done) seat = done.seatTo;
    if (done?.pause && random() < TURN_CHANCE) dir = -dir;
    if (queue.length > 0) {
      const next = queue[0];
      next.seatFrom = seat;
      return;
    }
    if (done?.moving || done?.pause || done?.edge) {
      if (walkBudget > 0) planLeg();
      else planActivities();
    } else {
      planWalk();
    }
  }

  planWalk();

  return {
    /** Start somewhere: walk mode just turned on. */
    reset() {
      seat = 0;
      gesture = null;
      planWalk();
    },

    /** Do this activity now (for testing: window.__avatarWalk in the app). */
    startActivity(id) {
      const activity = ACTIVITIES[id];
      if (!activity) return false;
      let seatNow = seat;
      queue = activity.steps(between).map((s) => {
        const seatTo = s.seat ?? seatNow;
        const planned = step(s.clip, s.seconds, {
          seatFrom: seatNow,
          seatTo,
          talk: s.talk,
        });
        seatNow = seatTo;
        return planned;
      });
      lastActivity = id;
      return true;
    },

    /** Walking direction, 1 = right. */
    getDir: () => dir,

    /**
     * @param {number} dt seconds
     * @param {{ held?: boolean, talking?: boolean, atEdge?: boolean }} input
     *   held: mouse over it, a menu, a drag…; atEdge: it has reached the
     *   screen edge it is walking toward.
     * @returns {{ clipId: string, moving: boolean, groundSpeed: number, dir: 1 | -1, faceWalk: boolean, seat: number }}
     */
    update(dt, { held = false, talking = false, atEdge = false } = {}) {
      let current = queue[0];

      if (current.moving && atEdge) {
        // Turn round and stop a moment; then walk back (no coin toss for a
        // turn here, or it would walk straight back into the edge).
        dir = -dir;
        queue = [step(IDLE, EDGE_PAUSE_SECONDS, { edge: true })];
        current = queue[0];
      }

      const seatNow = current.seatFrom + (current.seatTo - current.seatFrom) * (1 - current.left / current.total);
      const changingSeat = current.seatFrom !== current.seatTo;

      if (talking && !changingSeat) {
        if (current.talk) {
          // Seated: keep sitting and talk.
          return {
            clipId: current.talk,
            moving: false,
            groundSpeed: 0,
            dir,
            faceWalk: false,
            seat: seatNow,
          };
        }
        if (gesture) {
          gesture.left -= dt;
          if (gesture.left <= 0) {
            gesture = null;
            nextGestureIn = between(GESTURE_EVERY);
          }
        } else {
          nextGestureIn -= dt;
          if (nextGestureIn <= 0) {
            gesture = {
              clip: TALK_GESTURES[Math.floor(random() * TALK_GESTURES.length)],
              left: between(GESTURE_SECONDS),
            };
          }
        }
        return {
          clipId: gesture?.clip ?? TALK,
          moving: false,
          groundSpeed: 0,
          dir,
          faceWalk: false,
          seat: seatNow,
        };
      }
      if (!talking) {
        gesture = null;
      }

      if (current.moving && held) {
        return {
          clipId: IDLE,
          moving: false,
          groundSpeed: 0,
          dir,
          faceWalk: false,
          seat: seatNow,
        };
      }

      current.left -= dt;
      if (current.moving) walkBudget -= dt;
      const result = {
        clipId: current.clip,
        moving: current.moving,
        groundSpeed: current.moving ? ualClipById[current.clip].groundSpeed : 0,
        dir,
        faceWalk: current.moving,
        seat: seatNow,
      };
      if (current.left <= 0) advance();
      return result;
    },
  };
}
