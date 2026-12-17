/**
 * Window ids from Electron's desktopCapturer (`window:132538:0`) change every
 * time the captured app restarts, so a saved id goes stale. We also remember
 * the window title and use it to find the window again.
 *
 * Many apps put the document first and their own name last
 * ("My chat - Claude", "Some page - Google Chrome"), and that first part
 * changes all the time. So when the full title is gone we fall back to the
 * app name after the last " - ".
 */

const APP_NAME_SEPARATOR = ' - ';

/** @param {unknown} value */
function normalizeTitle(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

/**
 * "My chat - Claude" → "claude"; "Claude" → "claude".
 * @param {unknown} title
 */
export function appNameFromTitle(title) {
  const normalized = normalizeTitle(title);
  const cut = normalized.lastIndexOf(APP_NAME_SEPARATOR);
  return cut === -1 ? normalized : normalized.slice(cut + APP_NAME_SEPARATOR.length).trim();
}

/**
 * Pick the capture source to use for a saved window.
 * Order: same id (still open) → same title → same title ignoring case and
 * outer spaces → same app name → the saved id unchanged (old behaviour).
 *
 * @param {{ id: string, name: string }[]} sources from desktop:get-sources
 * @param {string | null} savedId
 * @param {string | null} savedName
 * @returns {string | null}
 */
export function resolveWindowSourceId(sources, savedId, savedName) {
  const list = Array.isArray(sources) ? sources : [];
  if (savedId && list.some((source) => source.id === savedId)) return savedId;

  if (savedName) {
    const exact = list.find((source) => source.name === savedName);
    if (exact) return exact.id;

    const wanted = normalizeTitle(savedName);
    const loose = wanted && list.find((source) => normalizeTitle(source.name) === wanted);
    if (loose) return loose.id;

    const app = appNameFromTitle(savedName);
    const sameApp = app && list.find((source) => appNameFromTitle(source.name) === app);
    if (sameApp) return sameApp.id;
  }

  return savedId ?? null;
}
