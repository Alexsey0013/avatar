/**
 * Ready-made phrases the avatar says out loud: which clip a request means.
 *
 * A folder holds one recording per file. A trailing number makes variants of
 * one phrase: `ready-1.mp3`, `ready-2.mp3` answer to `ready`, so a caller names
 * the occasion and the wording varies by itself.
 *
 * Free of React and asset imports so `node --test` can load it.
 */

/** @typedef {{ id: string, name: string }} VoicePhrase `id` reads the file. */

/** @param {string} fileName */
export function phraseNameFromFile(fileName) {
  return fileName.replace(/\.[^.]+$/, '').trim().toLowerCase();
}

/** `ready-2` → `ready`. A name that is only a number is its own group. */
export function phraseGroup(name) {
  return name.replace(/[\s_-]*\d+$/, '') || name;
}

/**
 * The clips a request may play: that exact one, or every variant of a phrase.
 * @param {string[]} names
 * @param {string} query
 * @returns {string[]}
 */
export function findPhrases(names, query) {
  const wanted = query.trim().toLowerCase();
  if (wanted === '') return [];
  if (names.includes(wanted)) return [wanted];
  return names.filter((name) => phraseGroup(name) === wanted);
}

/**
 * One of the variants, not the one heard last time when there is a choice.
 * @param {string[]} candidates
 * @param {string | null | undefined} last
 * @param {() => number} [random]
 * @returns {string | null}
 */
export function pickPhrase(candidates, last, random = Math.random) {
  const fresh = candidates.length > 1 ? candidates.filter((name) => name !== last) : candidates;
  return fresh[Math.floor(random() * fresh.length)] ?? null;
}
