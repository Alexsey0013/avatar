import test from 'node:test';
import assert from 'node:assert/strict';
import { createSequence } from './sequence.js';

const take = (next, n) => Array.from({ length: n }, () => next()?.id ?? null);
const playable = () => true;

test('intro once, then the loop for ever', () => {
  const next = createSequence(['hi'], ['a', 'b'], { playable });
  assert.deepEqual(take(next, 6), ['hi', 'a', 'b', 'a', 'b', 'a']);
});

test('a group is asked about when it comes up, and is whole or absent', () => {
  let taskbar = false;
  const sit = { needs: 'taskbar', steps: ['down', { id: 'sit', seconds: 90, seat: true }, 'up'] };
  const next = createSequence([], ['a', sit], { playable, allowed: (n) => n === 'taskbar' && taskbar });
  assert.deepEqual(take(next, 2), ['a', 'a']);
  taskbar = true;
  assert.equal(next().id, 'down');
  taskbar = false;
  assert.deepEqual(next(), { id: 'sit', seconds: 90, seat: true });
  assert.deepEqual(take(next, 2), ['up', 'a']);
});

test('clips that cannot be played are left out; nothing playable ends it', () => {
  assert.deepEqual(take(createSequence([], ['a', 'b'], { playable: (id) => id === 'b' }), 2), ['b', 'b']);
  assert.equal(createSequence(['x'], ['a'], { playable: () => false })(), null);
  assert.equal(createSequence([], [], { playable })(), null);
});
