import { ualClipInfo } from './ualClips.generated.js';

/**
 * Clips converted from Quaternius' Universal Animation Library (CC0) by
 * avatar/scripts/retarget-ual.mjs into src/assets/avatars/VRMA/UAL/.
 * `file` is the .vrma name there; duration and ground speed come from the
 * conversion (ualClips.generated.js). Only loops are offered in the
 * Animations menu: a one-shot picked there would end frozen on its last frame.
 */
const CLIPS = [
  ['walk', 'Walk', true],
  ['walk-formal', 'Walk (formal)', true],
  ['jog', 'Jog', true],
  ['idle', 'Idle', true],
  ['idle-talking', 'Idle Talking', true],
  ['sitting-enter', 'Sit down', false],
  ['sitting-idle', 'Sitting Idle', true],
  ['sitting-talking', 'Sitting Talking', true],
  ['sitting-exit', 'Stand up', false],
  ['crouch-idle', 'Crouch', true],
  ['fixing-kneeling', 'Fixing (kneeling)', true],
  ['dance', 'Dance', true],
  ['spell-enter', 'Spell: raise hands', false],
  ['spell-idle', 'Spell: hold', true],
  ['spell-shoot', 'Spell: cast', false],
  ['spell-exit', 'Spell: lower hands', false],
  ['pickup', 'Pick up', false],
  ['interact', 'Interact', false],
  ['jump-start', 'Jump: take off', false],
  ['jump-loop', 'Jump: in the air', true],
  ['jump-land', 'Jump: land', false],
  ['roll', 'Roll', false],
];

/** @type {{ id: string, file: string, label: string, loop: boolean, duration: number, groundSpeed: number }[]} */
export const ualClips = CLIPS.map(([file, label, loop]) => {
  const info = ualClipInfo[file];
  if (!info) throw new Error(`ualClips: ${file} missing from ualClips.generated.js`);
  return { id: `ual-${file}`, file, label, loop, duration: info.duration, groundSpeed: info.groundSpeed };
});

/** @type {Record<string, (typeof ualClips)[number]>} */
export const ualClipById = Object.fromEntries(ualClips.map((clip) => [clip.id, clip]));
