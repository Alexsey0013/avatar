"use strict";

// Per-app audio for "Pick app window" on Windows.
//
// Chromium cannot capture one window's audio on Windows: a `window:*` desktop
// source silently falls back to whole-system loopback, so the avatar also
// lip-syncs to a Zoom call or YouTube in the background. WASAPI *process*
// loopback (Windows build 20348+) can, so the main process captures the
// picked window's app (and its child processes, where Chromium-based apps
// such as Claude play their audio) and streams the PCM to the window.
//
// Anything that stops this from working — another OS, an older build, the
// native module missing, the window's process not found — is reported as
// `{ ok: false }` and the window falls back to the old capture, telling the
// user that it now hears the whole PC.

const os = require("node:os");
const { execFile } = require("node:child_process");

/** First Windows build with PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE. */
const MIN_PROCESS_LOOPBACK_BUILD = 20348;
const FIND_PROCESS_TIMEOUT_MS = 8000;

/**
 * `window:132538:0` → 132538 (the HWND). Screens and anything else → null.
 * @param {unknown} sourceId
 * @returns {number | null}
 */
function parseWindowHandle(sourceId) {
  const match = /^window:(\d+):/.exec(typeof sourceId === "string" ? sourceId : "");
  if (!match) return null;
  const handle = Number(match[1]);
  return Number.isSafeInteger(handle) && handle > 0 ? handle : null;
}

/**
 * @param {string} platform os.platform()
 * @param {string} release os.release(), e.g. "10.0.22631"
 */
function supportsProcessLoopback(platform, release) {
  if (platform !== "win32") return false;
  const build = Number(String(release).split(".")[2]);
  return Number.isFinite(build) && build >= MIN_PROCESS_LOOPBACK_BUILD;
}

// Finds the process that owns the window, then walks up while the parent is
// the same executable, so a window owned by a helper still captures the whole
// app. The handle is passed as a validated integer, never as free text.
const FIND_ROOT_PROCESS_SCRIPT = `
$handle = [int64]$args[0]
$owner = Get-Process | Where-Object { [int64]$_.MainWindowHandle -eq $handle } | Select-Object -First 1
if (-not $owner) { exit 3 }
$current = Get-CimInstance Win32_Process -Filter "ProcessId=$($owner.Id)"
for ($i = 0; $i -lt 16; $i++) {
  $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($current.ParentProcessId)"
  if (-not $parent -or $parent.Name -ne $current.Name) { break }
  $current = $parent
}
[Console]::Out.Write($current.ProcessId)
`;

/**
 * @param {number} windowHandle
 * @returns {Promise<number | null>}
 */
function findRootProcessId(windowHandle) {
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `& { ${FIND_ROOT_PROCESS_SCRIPT} } ${windowHandle}`,
      ],
      { windowsHide: true, timeout: FIND_PROCESS_TIMEOUT_MS },
      (error, stdout) => {
        const pid = Number(String(stdout).trim());
        resolve(!error && Number.isSafeInteger(pid) && pid > 0 ? pid : null);
      },
    );
  });
}

/**
 * One capture at a time, owned by the main process.
 * @param {{ loadAddon?: () => any, findProcessId?: typeof findRootProcessId, platform?: string, release?: string }} [deps]
 */
function createProcessAudio(deps = {}) {
  const loadAddon = deps.loadAddon ?? (() => require("loopback-capture"));
  const findProcessId = deps.findProcessId ?? findRootProcessId;
  const platform = deps.platform ?? os.platform();
  const release = deps.release ?? os.release();

  let capture = null;

  function stop() {
    const active = capture;
    capture = null;
    if (!active) return;
    try {
      active.stop();
    } catch {
      // already stopped or failed; nothing left to release
    }
  }

  /**
   * @param {string} sourceId desktopCapturer id of the picked window
   * @param {(chunk: Buffer) => void} onChunk 16-bit PCM, stereo, 48 kHz
   * @returns {Promise<{ ok: true, pid: number } | { ok: false, reason: string }>}
   */
  async function start(sourceId, onChunk) {
    stop();

    if (!supportsProcessLoopback(platform, release)) {
      return { ok: false, reason: "unsupported-os" };
    }
    const handle = parseWindowHandle(sourceId);
    if (!handle) return { ok: false, reason: "not-a-window" };

    let addon;
    try {
      addon = loadAddon();
    } catch {
      return { ok: false, reason: "module-missing" };
    }

    const pid = await findProcessId(handle);
    if (!pid) return { ok: false, reason: "process-not-found" };

    const next = new addon.LoopbackCapture();
    try {
      next.start(pid, onChunk);
    } catch (cause) {
      return { ok: false, reason: `start-failed: ${cause?.message ?? cause}` };
    }
    capture = next;
    return { ok: true, pid };
  }

  return { start, stop };
}

module.exports = {
  createProcessAudio,
  findRootProcessId,
  parseWindowHandle,
  supportsProcessLoopback,
  MIN_PROCESS_LOOPBACK_BUILD,
};
