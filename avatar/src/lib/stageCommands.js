/**
 * Resolves a request into an action, or into the reason it cannot be honoured.
 * `useStageCommands` is the only thing that applies one.
 *
 * Free of React and asset imports so `node --test` can load it — which is also
 * why the specifiers below carry `.js`: Vite resolves either way, node only
 * with.
 */

import {
  defaultAnimationId,
  findAnimation,
  resolveAnimationId,
} from '../config/animationLookup.js';
import { normalizeEnvironmentSelection } from '../config/environmentSelection.js';
import { findPhrases, phraseGroup } from './voicePhrases.js';
import {
  DEFAULT_EMOTION_SECONDS,
  EMOTION_IDS,
  MAX_EMOTION_SECONDS,
  MIN_EMOTION_SECONDS,
  NEUTRAL_EXPRESSION,
} from '../config/expressions.js';

/** @typedef {import('../config/animationLookup.js').AnimationEntry} AnimationEntry */
/** @typedef {import('../config/environmentSelection.js').EnvironmentSelection} EnvironmentSelection */

/**
 * What is currently valid. All of it is runtime state: a custom folder replaces
 * the animation catalog wholesale, desktop and browser expose different capture
 * sources, and each model brings its own face.
 * @typedef {Object} StageCommandContext
 * @property {AnimationEntry[]} animationCatalog
 * @property {string[]} avatarIds
 * @property {string[]} environmentIds
 * @property {string[]} audioSourceIds
 * @property {string[] | null} [emotionIds] Emotions the loaded model can show;
 *   null until the first model has loaded.
 * @property {string[]} [phraseNames] Recordings in the user's voice folder.
 * @property {boolean} [voiceEnabled] The user's switch for spoken phrases.
 */

/**
 * `select` changes what the stage is set to and is persisted; `once` overlays a
 * single pass and leaves the selection alone.
 * @typedef {'select' | 'once'} AnimationMode
 */

/**
 * @typedef {{ kind: 'animation.play', animationId: string, mode: AnimationMode }
 *   | { kind: 'animation.stop' }
 *   | { kind: 'expression.set', expression: string, seconds: number, intensity: number }
 *   | { kind: 'avatar.set', avatarId: string }
 *   | { kind: 'environment.set', selection: EnvironmentSelection }
 *   | { kind: 'audio.source', audioSourceId: string }
 *   | { kind: 'voice.say', phrase: string }
 *   | { kind: 'voice.stop' }} StageAction
 */

/**
 * @typedef {{ ok: true, action: StageAction }
 *   | { ok: false, code: StageErrorCode, error: string }} StageCommandResult
 */

/**
 * @typedef {'unknown-command' | 'bad-payload' | 'unknown-animation'
 *   | 'unknown-avatar' | 'unknown-environment' | 'unknown-audio-source'
 *   | 'unknown-expression' | 'unsupported-expression'
 *   | 'not-playable-once' | 'unknown-phrase' | 'voice-off'} StageErrorCode
 */

export const STAGE_COMMANDS = Object.freeze([
  'animation.play',
  'animation.default',
  'animation.stop',
  'expression.set',
  'avatar.set',
  'environment.set',
  'audio.source',
  'voice.say',
  'voice.stop',
]);

/**
 * A one-shot has to end by itself for the selection to come back, so only a
 * single VRMA clip qualifies — the Default sequence loops for as long as it is
 * selected. Exported because `/v1/state` advertises the same flag (Refs #6).
 *
 * @param {AnimationEntry} entry
 */
export function isPlayableOnce(entry) {
  return entry?.source === 'vrma' && Boolean(entry.vrmaUrl);
}

/**
 * @param {StageErrorCode} code
 * @param {string} error
 * @returns {StageCommandResult}
 */
function fail(code, error) {
  return { ok: false, code, error };
}

/**
 * @param {unknown} payload
 * @returns {string | null}
 */
function readId(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const raw = /** @type {Record<string, unknown>} */ (payload).id;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Absent means `select`, so every caller written before one-shots existed keeps
 * its meaning.
 * @param {unknown} payload
 * @returns {AnimationMode | null} null when present but not a known mode
 */
function readMode(payload) {
  if (!payload || typeof payload !== 'object') return 'select';
  const raw = /** @type {Record<string, unknown>} */ (payload).mode;
  if (raw === undefined || raw === null) return 'select';
  return raw === 'select' || raw === 'once' ? raw : null;
}

/**
 * An optional number of the payload.
 * @param {unknown} payload
 * @param {string} key
 * @param {number} fallback When absent.
 * @param {number} min
 * @param {number} max
 * @returns {number | null} null when present but not a number in range
 */
function readNumber(payload, key, fallback, min, max) {
  const raw = /** @type {Record<string, unknown>} */ (payload)[key];
  if (raw === undefined || raw === null) return fallback;
  return typeof raw === 'number' && raw >= min && raw <= max ? raw : null;
}

/**
 * Reports acceptance only: a VRM or an environment image may still be loading
 * when this returns.
 *
 * @param {unknown} command
 * @param {unknown} payload
 * @param {StageCommandContext} context
 * @returns {StageCommandResult}
 */
export function resolveStageCommand(command, payload, context) {
  // Not `= []` defaults: those cover a missing key but not a null one, and this
  // must never throw.
  const source = /** @type {Record<string, unknown>} */ (context ?? {});
  const animationCatalog = Array.isArray(source.animationCatalog) ? source.animationCatalog : [];
  const avatarIds = Array.isArray(source.avatarIds) ? source.avatarIds : [];
  const environmentIds = Array.isArray(source.environmentIds) ? source.environmentIds : [];
  const audioSourceIds = Array.isArray(source.audioSourceIds) ? source.audioSourceIds : [];
  const emotionIds = Array.isArray(source.emotionIds) ? source.emotionIds : null;
  const phraseNames = Array.isArray(source.phraseNames) ? source.phraseNames : [];

  switch (command) {
    case 'animation.play': {
      const query = readId(payload);
      if (!query) return fail('bad-payload', 'animation.play needs an id: { "id": "vrma-03" }.');

      const mode = readMode(payload);
      if (!mode) return fail('bad-payload', 'animation.play mode must be "select" or "once".');

      // Labels too: a custom folder hashes its ids from file paths, so the
      // label is the only name a caller can be expected to know.
      const entry = findAnimation(animationCatalog, query);
      if (!entry) return fail('unknown-animation', `No animation matches "${query}".`);

      if (mode === 'once' && !isPlayableOnce(entry)) {
        return fail('not-playable-once', `"${entry.label}" is not a single clip; play it with mode "select".`);
      }

      return { ok: true, action: { kind: 'animation.play', animationId: entry.id, mode } };
    }

    case 'animation.default': {
      // A custom folder has no Default sequence; fall back rather than fail.
      const animationId = resolveAnimationId(animationCatalog, defaultAnimationId);
      return { ok: true, action: { kind: 'animation.play', animationId, mode: 'select' } };
    }

    case 'animation.stop':
      // Ends a one-shot early. Cancelling something already finished is not an
      // error, so this takes no payload and cannot fail.
      return { ok: true, action: { kind: 'animation.stop' } };

    case 'expression.set': {
      const expression = readId(payload)?.toLowerCase();
      if (!expression) {
        return fail('bad-payload', 'expression.set needs an id: { "id": "happy" }.');
      }
      const seconds = readNumber(
        payload,
        'seconds',
        DEFAULT_EMOTION_SECONDS,
        MIN_EMOTION_SECONDS,
        MAX_EMOTION_SECONDS,
      );
      if (seconds === null) {
        return fail(
          'bad-payload',
          `expression.set seconds must be a number from ${MIN_EMOTION_SECONDS} to ${MAX_EMOTION_SECONDS}.`,
        );
      }
      const intensity = readNumber(payload, 'intensity', 1, 0, 1);
      if (intensity === null) {
        return fail('bad-payload', 'expression.set intensity must be a number from 0 to 1.');
      }

      if (expression !== NEUTRAL_EXPRESSION) {
        if (!EMOTION_IDS.includes(expression)) {
          return fail(
            'unknown-expression',
            `No expression "${expression}". Known: ${[...EMOTION_IDS, NEUTRAL_EXPRESSION].join(', ')}.`,
          );
        }
        if (emotionIds && !emotionIds.includes(expression)) {
          return fail('unsupported-expression', `This avatar has no "${expression}" face.`);
        }
      }

      return { ok: true, action: { kind: 'expression.set', expression, seconds, intensity } };
    }

    case 'avatar.set': {
      // Ids only: bundled labels are "Avatar 1"…"Avatar 3" and a folder's are
      // filenames, so matching them buys ambiguity and no expressiveness.
      const avatarId = readId(payload);
      if (!avatarId) return fail('bad-payload', 'avatar.set needs an id: { "id": "avatar2" }.');
      if (!avatarIds.includes(avatarId)) {
        return fail('unknown-avatar', `No avatar with id "${avatarId}".`);
      }

      return { ok: true, action: { kind: 'avatar.set', avatarId } };
    }

    case 'environment.set': {
      const selection = normalizeEnvironmentSelection(payload);
      if (!selection) {
        return fail(
          'bad-payload',
          'environment.set needs { "type": "env", "id": … }, { "type": "color", "value": "#rrggbb" } or { "type": "none" }.',
        );
      }
      if (selection.type === 'env' && !environmentIds.includes(selection.id)) {
        return fail('unknown-environment', `No environment with id "${selection.id}".`);
      }

      return { ok: true, action: { kind: 'environment.set', selection } };
    }

    case 'audio.source': {
      const audioSourceId = readId(payload);
      if (!audioSourceId) {
        return fail('bad-payload', 'audio.source needs an id: { "id": "microphone" }.');
      }
      if (!audioSourceIds.includes(audioSourceId)) {
        return fail('unknown-audio-source', `No audio source "${audioSourceId}" in this runtime.`);
      }

      return { ok: true, action: { kind: 'audio.source', audioSourceId } };
    }

    case 'voice.say': {
      const phrase = readId(payload)?.toLowerCase();
      if (!phrase) return fail('bad-payload', 'voice.say needs an id: { "id": "ready" }.');
      if (source.voiceEnabled === false) return fail('voice-off', 'Voice phrases are switched off.');
      if (findPhrases(phraseNames, phrase).length === 0) {
        const known = [...new Set(phraseNames.map(phraseGroup))].join(', ');
        return fail('unknown-phrase', `No phrase "${phrase}". Known: ${known || 'none, no voice folder'}.`);
      }

      return { ok: true, action: { kind: 'voice.say', phrase } };
    }

    case 'voice.stop':
      return { ok: true, action: { kind: 'voice.stop' } };

    default:
      return fail(
        'unknown-command',
        `Unknown command "${String(command)}". Known: ${STAGE_COMMANDS.join(', ')}.`,
      );
  }
}
