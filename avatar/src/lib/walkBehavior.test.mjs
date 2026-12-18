import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVITIES, TALK_GESTURES, WALK_BUDGET, createWalkBehavior } from './walkBehavior.js';
import { ualClipById } from '../config/ualClips.js';

function seeded(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function run(behavior, seconds, input = {}, dt = 1 / 30) {
  const frames = [];
  for (let t = 0; t < seconds; t += dt) frames.push(behavior.update(dt, input));
  return frames;
}

const mid = (r) => (Array.isArray(r) ? (r[0] + r[1]) / 2 : r);

test('every clip it can ask for exists', () => {
  for (const activity of Object.values(ACTIVITIES)) {
    for (const step of activity.steps(mid)) assert.ok(ualClipById[step.clip], step.clip);
  }
});

test('activities last a good while: sitting ~20 min, dancing ~2 min', () => {
  const length = (id) => ACTIVITIES[id].steps(mid).reduce((sum, s) => sum + mid(s.seconds), 0);
  assert.ok(Math.abs(length('sit') / 60 - 20) < 1, `sit ${length('sit') / 60} min`);
  assert.ok(Math.abs(length('dance') / 60 - 2) < 0.1, `dance ${length('dance') / 60} min`);
  for (const id of Object.keys(ACTIVITIES)) assert.ok(length(id) >= 10, `${id} ${length(id)} s`);
});

test('jogs only now and then', () => {
  const frames = run(createWalkBehavior({ random: seeded(11) }), 3 * 3600, {}, 0.25);
  const moving = frames.filter((f) => f.moving);
  const jog = moving.filter((f) => f.clipId === 'ual-jog').length / moving.length;
  assert.ok(jog < 0.05, `jog share ${jog}`);
});

test('walks first, then does other things, then walks again', () => {
  const behavior = createWalkBehavior({ random: seeded(3) });
  const frames = run(behavior, WALK_BUDGET[1] + 30 * 60, {}, 0.25);
  assert.equal(frames[0].moving, true, 'starts walking');
  const firstStill = frames.findIndex((f, i) => i > 0 && !f.moving && !['ual-idle'].includes(f.clipId));
  assert.ok(firstStill > 0, 'got to an activity');
  assert.ok(firstStill / 4 >= WALK_BUDGET[0], `walked at least a minute first (${(firstStill / 4).toFixed(0)} s)`);
  assert.ok(
    frames.slice(firstStill).some((f) => f.moving),
    'walks again afterwards',
  );
});

test('only walking clips move, with their measured speed', () => {
  const frames = run(createWalkBehavior({ random: seeded(5) }), 400);
  for (const f of frames) {
    if (f.moving) assert.ok(f.groundSpeed > 0.5, f.clipId);
    else assert.equal(f.groundSpeed, 0);
    assert.equal(f.faceWalk, f.moving);
  }
});

test('reaching an edge turns it round after a short stop', () => {
  const behavior = createWalkBehavior({ random: seeded(9) });
  const dir = behavior.getDir();
  const f = behavior.update(0.03, { atEdge: true });
  assert.equal(f.moving, false);
  assert.equal(behavior.getDir(), -dir);
  const after = run(behavior, 1.5);
  assert.equal(after.at(-1).moving, true, 'walks back after a short stop');
  assert.equal(behavior.getDir(), -dir, 'away from the edge');
});

test('held: stops walking and faces the user', () => {
  const behavior = createWalkBehavior({ random: seeded(2) });
  const f = behavior.update(0.03, { held: true });
  assert.deepEqual([f.moving, f.clipId, f.faceWalk], [false, 'ual-idle', false]);
});

test('talking while standing: talking pose and now and then a gesture', () => {
  const behavior = createWalkBehavior({ random: seeded(4) });
  const frames = run(behavior, 40, { talking: true });
  assert.ok(frames.every((f) => !f.moving));
  assert.ok(frames.some((f) => f.clipId === 'ual-idle-talking'));
  assert.ok(
    frames.some((f) => TALK_GESTURES.includes(f.clipId)),
    'gestured',
  );
});

test('sits down over the sit-down clip, talks seated, stands back up', () => {
  // Force the sit activity: only sit is left after walking.
  const behavior = createWalkBehavior({ random: () => 0.0001 });
  let frames = run(behavior, WALK_BUDGET[0] + 30);
  const sitStart = frames.findIndex((f) => f.clipId === 'ual-sitting-enter');
  assert.ok(sitStart > 0, 'sat down');
  const seated = frames.slice(sitStart).find((f) => f.clipId === 'ual-sitting-idle');
  assert.ok(seated && seated.seat > 0.99, 'fully seated');
  frames = run(behavior, 2, { talking: true });
  assert.equal(frames.at(-1).clipId, 'ual-sitting-talking');
  frames = run(behavior, 25 * 60, {}, 0.25);
  const exit = frames.findIndex((f) => f.clipId === 'ual-sitting-exit');
  assert.ok(exit > 0, 'stood up');
  assert.ok(exit / 4 / 60 > 15, `sat ~20 min (${(exit / 4 / 60).toFixed(1)})`);
  assert.ok(frames[exit + 10].seat < 0.01, 'standing again');
});
