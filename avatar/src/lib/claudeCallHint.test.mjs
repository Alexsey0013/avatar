import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { claudeCallHint } from './claudeCallHint.js';

describe('claudeCallHint', () => {
  it('says nothing when the call toggled or the click was ignored', () => {
    assert.equal(claudeCallHint({ ok: true, action: 'start' }), null);
    assert.equal(claudeCallHint({ ok: false, reason: 'busy' }), null);
    assert.equal(claudeCallHint(null), null);
  });

  it('explains why nothing happened', () => {
    assert.match(claudeCallHint({ ok: false, reason: 'claude-not-running' }), /Open the Claude app/);
    assert.match(claudeCallHint({ ok: false, reason: 'button-not-found' }), /Talk to Claude/);
    assert.match(claudeCallHint({ ok: false, reason: 'timeout' }), /Could not reach/);
  });
});
