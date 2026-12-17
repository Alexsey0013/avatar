"use strict";

// Double-click on the avatar starts or ends a "Talk to Claude" voice call in
// the Claude desktop app (Windows).
//
// The Claude app has no shortcut for this, so a PowerShell helper presses the
// call button through Windows UI Automation (InvokePattern). Things learned
// by trying it against the real app:
// - A window behind other windows can be pressed as is.
// - A minimized Chromium window accepts the press but defers it until it is
//   shown, so the helper shows it without activation and minimizes it again
//   once the call state has flipped.
// - Starting a call brings Claude to the front, so the helper gives the
//   foreground back to the window that had it.
//
// One long-lived helper process answers one JSON line per "toggle" line, so a
// double-click does not pay for starting PowerShell and loading UIA each time.

const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const { spawn } = require("node:child_process");

/** Button names as the Claude app exposes them (UI language dependent). */
const DEFAULT_BUTTON_NAMES = Object.freeze({
  start: ["Поговорить с Claude", "Talk to Claude"],
  end: ["Завершить звонок", "End call"],
});

/** Optional override, so a renamed button can be fixed without a rebuild. */
const OVERRIDE_FILE = "claude-call.json";
const TOGGLE_TIMEOUT_MS = 10000;

/** @param {unknown} value */
function asNameList(value, fallback) {
  if (!Array.isArray(value)) return [...fallback];
  const names = value.filter((entry) => typeof entry === "string" && entry.trim() !== "");
  return names.length > 0 ? names : [...fallback];
}

/**
 * Read `claude-call.json` from userData: `{ "start": [...], "end": [...] }`.
 * Missing or broken file → defaults.
 * @param {string | null} userDataDir
 */
function loadButtonNames(userDataDir) {
  let raw = {};
  if (userDataDir) {
    try {
      raw = JSON.parse(fs.readFileSync(path.join(userDataDir, OVERRIDE_FILE), "utf8")) ?? {};
    } catch {
      raw = {};
    }
  }
  return {
    start: asNameList(raw.start, DEFAULT_BUTTON_NAMES.start),
    end: asNameList(raw.end, DEFAULT_BUTTON_NAMES.end),
  };
}

/** @param {string} value */
function psLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

/**
 * The helper script. Windows PowerShell 5.1 compatible; passed as
 * -EncodedCommand (UTF-16), so non-ASCII button names survive.
 * @param {{ start: string[], end: string[] }} names
 */
function buildHelperScript(names) {
  return `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Namespace AvatarCall -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr h);
[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, System.IntPtr p);
[DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
[DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
'@
$startNames = @(${names.start.map(psLiteral).join(", ")})
$endNames = @(${names.end.map(psLiteral).join(", ")})
$SW_SHOWNOACTIVATE = 4
$SW_SHOWMINNOACTIVE = 7
$buttonCondition = New-Object Windows.Automation.PropertyCondition(
  [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)

function Get-CallButtons($root, [bool]$retry) {
  $all = $root.FindAll([Windows.Automation.TreeScope]::Descendants, $buttonCondition)
  # Chromium builds its accessibility tree on the first request.
  if ($retry -and $all.Count -lt 10) {
    Start-Sleep -Milliseconds 800
    $all = $root.FindAll([Windows.Automation.TreeScope]::Descendants, $buttonCondition)
  }
  $found = @{ Start = $null; End = $null }
  foreach ($button in $all) {
    $name = $button.Current.Name
    if (-not $found.End -and $endNames -contains $name) { $found.End = $button }
    if (-not $found.Start -and $startNames -contains $name) { $found.Start = $button }
  }
  $found
}

function Set-Focus([System.IntPtr]$window) {
  if ($window -eq [System.IntPtr]::Zero) { return $false }
  if ([AvatarCall.Win]::SetForegroundWindow($window)) { return $true }
  $foregroundThread = [AvatarCall.Win]::GetWindowThreadProcessId([AvatarCall.Win]::GetForegroundWindow(), [System.IntPtr]::Zero)
  $me = [AvatarCall.Win]::GetCurrentThreadId()
  [void][AvatarCall.Win]::AttachThreadInput($me, $foregroundThread, $true)
  $ok = [AvatarCall.Win]::SetForegroundWindow($window)
  [void][AvatarCall.Win]::AttachThreadInput($me, $foregroundThread, $false)
  $ok
}

# Every top-level window of the Claude app. MainWindowHandle is not enough:
# for a while it can point at a short-lived helper window with no buttons.
function Get-ClaudeWindows {
  $ids = @(Get-Process -Name claude -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
  if ($ids.Count -eq 0) { return @() }
  $windows = [Windows.Automation.AutomationElement]::RootElement.FindAll(
    [Windows.Automation.TreeScope]::Children, [Windows.Automation.Condition]::TrueCondition)
  @($windows | Where-Object { $ids -contains $_.Current.ProcessId -and $_.Current.NativeWindowHandle -ne 0 } |
    Sort-Object { -($_.Current.BoundingRectangle.Width * $_.Current.BoundingRectangle.Height) })
}

# The window that shows the call button, with the buttons found in it.
function Find-CallWindow {
  $windows = Get-ClaudeWindows
  if ($windows.Count -eq 0) { return @{ Running = $false } }
  foreach ($root in $windows) {
    $buttons = Get-CallButtons $root $true
    if ($buttons.Start -or $buttons.End) {
      return @{ Running = $true; Root = $root; Window = [System.IntPtr]$root.Current.NativeWindowHandle; Buttons = $buttons }
    }
  }
  @{ Running = $true }
}

function Invoke-Toggle {
  $previous = [AvatarCall.Win]::GetForegroundWindow()
  $found = Find-CallWindow
  if (-not $found.Running) { return @{ ok = $false; reason = 'claude-not-running' } }
  if (-not $found.Root) { return @{ ok = $false; reason = 'button-not-found' } }
  $root = $found.Root
  $window = $found.Window
  $buttons = $found.Buttons
  if ($buttons.End) { $target = $buttons.End; $action = 'end' }
  else { $target = $buttons.Start; $action = 'start' }

  $wasMinimized = [AvatarCall.Win]::IsIconic($window)
  $target.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
  # A minimized window only runs the press once it is shown.
  if ($wasMinimized) { [void][AvatarCall.Win]::ShowWindow($window, $SW_SHOWNOACTIVATE) }

  $flipped = $false
  for ($i = 0; $i -lt 15; $i++) {
    Start-Sleep -Milliseconds 100
    $now = Get-CallButtons $root $false
    if (($action -eq 'start' -and $now.End) -or ($action -eq 'end' -and $now.Start)) { $flipped = $true; break }
  }

  if ($wasMinimized) { [void][AvatarCall.Win]::ShowWindow($window, $SW_SHOWMINNOACTIVE) }
  if ($action -eq 'start') { Start-Sleep -Milliseconds 300 }
  $focusRestored = $false
  if ($previous -ne $window -and [AvatarCall.Win]::GetForegroundWindow() -ne $previous) {
    $focusRestored = Set-Focus $previous
  }
  @{ ok = $true; action = $action; confirmed = $flipped; wasMinimized = $wasMinimized; focusRestored = $focusRestored }
}

function Invoke-Warm {
  # Build Chromium's accessibility tree ahead of the first double-click.
  [void](Find-CallWindow)
  @{ ok = $true; action = 'warm' }
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  try {
    if ($line -eq 'warm') { $result = Invoke-Warm } else { $result = Invoke-Toggle }
  } catch { $result = @{ ok = $false; reason = 'error: ' + $_.Exception.Message } }
  [Console]::Out.WriteLine(($result | ConvertTo-Json -Compress))
}
`;
}

/** @param {string} script */
function encodePowerShell(script) {
  return Buffer.from(script, "utf16le").toString("base64");
}

/**
 * @param {{ userDataDir?: string | null, spawnHelper?: (script: string) => import('node:child_process').ChildProcess, platform?: string }} [deps]
 */
function createClaudeCall(deps = {}) {
  const platform = deps.platform ?? process.platform;
  const spawnHelper =
    deps.spawnHelper ??
    ((script) =>
      spawn(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encodePowerShell(script)],
        { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
      ));

  let helper = null;
  let waiting = null;
  let busy = false;
  let queue = Promise.resolve();

  function stopHelper() {
    const current = helper;
    helper = null;
    if (waiting) {
      waiting({ ok: false, reason: "helper-exited" });
      waiting = null;
    }
    if (current && !current.killed) current.kill();
  }

  function ensureHelper() {
    if (helper) return helper;
    const child = spawnHelper(buildHelperScript(loadButtonNames(deps.userDataDir ?? null)));
    child.stdout.setEncoding("utf8");
    readline.createInterface({ input: child.stdout }).on("line", (line) => {
      if (!waiting) return;
      let result;
      try {
        result = JSON.parse(line);
      } catch {
        result = { ok: false, reason: "bad-helper-output" };
      }
      const resolve = waiting;
      waiting = null;
      resolve(result);
    });
    child.on("exit", () => {
      if (helper === child) stopHelper();
    });
    child.on("error", () => {
      if (helper === child) stopHelper();
    });
    helper = child;
    return child;
  }

  /** One command at a time: the helper answers one line per line it reads. */
  function ask(command) {
    const run = queue.then(async () => {
      const child = ensureHelper();
      const answer = new Promise((resolve) => {
        waiting = resolve;
      });
      const timeout = new Promise((resolve) => {
        setTimeout(() => resolve({ ok: false, reason: "timeout" }), TOGGLE_TIMEOUT_MS).unref?.();
      });
      child.stdin.write(`${command}\n`);
      const result = await Promise.race([answer, timeout]);
      if (result.reason === "timeout") stopHelper();
      return result;
    });
    queue = run.catch(() => {});
    return run;
  }

  let warmed = false;

  /** Start the helper early (on the first press), so the first call is quick. */
  function warm() {
    if (platform !== "win32" || warmed || helper) return;
    warmed = true;
    void ask("warm");
  }

  /** @returns {Promise<{ ok: boolean, reason?: string, action?: 'start' | 'end', confirmed?: boolean }>} */
  async function toggle() {
    if (platform !== "win32") return { ok: false, reason: "unsupported-os" };
    // A second double-click while the first is still pressing is ignored.
    if (busy) return { ok: false, reason: "busy" };
    busy = true;
    try {
      return await ask("toggle");
    } finally {
      busy = false;
    }
  }

  return { toggle, warm, stop: stopHelper };
}

module.exports = {
  buildHelperScript,
  createClaudeCall,
  DEFAULT_BUTTON_NAMES,
  encodePowerShell,
  loadButtonNames,
};
