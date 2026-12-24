/**
 * Order of the clips in a sequence entry (the Default animation): the intro
 * once, then the loop for ever. Pure, so `node --test` can load it.
 *
 * An item is one of:
 * - 'clip-id' — the clip played once;
 * - { id, seconds } — a looping clip held for that long;
 * - { needs, steps } — a few steps that belong together (sit down, sit, stand
 *   up), left out when `allowed(needs)` says no at the moment they come up.
 * Any step may carry `seat: true`: the avatar is down on the taskbar edge.
 *
 * @typedef {{ id: string, seconds?: number, seat?: boolean }} SequenceStep
 * @typedef {string | SequenceStep | { needs?: string, steps: (string | SequenceStep)[] }} SequenceItem
 */

/**
 * @param {SequenceItem[]} intro
 * @param {SequenceItem[]} loop
 * @param {{ playable: (id: string) => boolean, allowed?: (needs: string) => boolean }} checks
 * @returns {() => SequenceStep | null} next step, null when nothing can be played
 */
export function createSequence(intro, loop, { playable, allowed = () => true }) {
  let queue = [...intro];

  return function next() {
    // One refill per call: a loop with nothing to play must not spin for ever.
    for (let refills = 0; refills < 2; ) {
      if (queue.length === 0) {
        refills += 1;
        if (refills < 2) queue = [...loop];
        continue;
      }
      const item = queue.shift();
      if (typeof item === 'object' && item.steps) {
        if (!item.needs || allowed(item.needs)) queue.unshift(...item.steps);
        continue;
      }
      const step = typeof item === 'string' ? { id: item } : item;
      if (playable(step.id)) return step;
    }
    return null;
  };
}
