/**
 * Short text shown over the avatar after a double-click tried to start or end
 * a Claude voice call (electron/claude-call.cjs). Success shows nothing: the
 * call itself is the feedback.
 *
 * @param {{ ok?: boolean, reason?: string } | null | undefined} result
 * @returns {string | null}
 */
export function claudeCallHint(result) {
  if (!result || result.ok) return null;
  switch (result.reason) {
    case 'claude-not-running':
      return 'Open the Claude app to talk.';
    case 'button-not-found':
      return 'Could not find the Talk to Claude button.';
    case 'unsupported-os':
      return 'Double-click calls work on Windows only.';
    case 'busy':
      return null;
    default:
      return 'Could not reach the Claude app.';
  }
}

export const CLAUDE_CALL_HINT_MS = 4000;
