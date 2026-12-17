"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter, once } = require("node:events");
const { PassThrough } = require("node:stream");
const test = require("node:test");
const {
  buildHelperScript,
  createClaudeCall,
  DEFAULT_BUTTON_NAMES,
  loadButtonNames,
} = require("./claude-call.cjs");

test("loadButtonNames falls back to defaults and accepts an override file", () => {
  assert.deepEqual(loadButtonNames(null), {
    start: [...DEFAULT_BUTTON_NAMES.start],
    end: [...DEFAULT_BUTTON_NAMES.end],
  });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "claude-call-"));
  try {
    fs.writeFileSync(path.join(dir, "claude-call.json"), JSON.stringify({ start: ["Speak"], end: [] }));
    assert.deepEqual(loadButtonNames(dir), { start: ["Speak"], end: [...DEFAULT_BUTTON_NAMES.end] });

    fs.writeFileSync(path.join(dir, "claude-call.json"), "{ not json");
    assert.deepEqual(loadButtonNames(dir).start, [...DEFAULT_BUTTON_NAMES.start]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("buildHelperScript quotes button names as PowerShell literals", () => {
  const script = buildHelperScript({ start: ["Talk to 'Claude'"], end: ["Завершить звонок"] });
  assert.match(script, /\$startNames = @\('Talk to ''Claude'''\)/);
  assert.match(script, /\$endNames = @\('Завершить звонок'\)/);
});

function fakeHelper(answer) {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.kill = () => {
    child.killed = true;
  };
  child.stdin.on("data", () => {
    setTimeout(() => child.stdout.write(`${JSON.stringify(answer)}\n`), 20);
  });
  return child;
}

test("toggle asks one long-lived helper and ignores a second click while busy", async () => {
  let spawned = 0;
  const call = createClaudeCall({
    platform: "win32",
    spawnHelper: () => {
      spawned += 1;
      return fakeHelper({ ok: true, action: "start", confirmed: true });
    },
  });

  const first = call.toggle();
  assert.deepEqual(await call.toggle(), { ok: false, reason: "busy" });
  assert.deepEqual(await first, { ok: true, action: "start", confirmed: true });
  assert.equal((await call.toggle()).ok, true);
  assert.equal(spawned, 1);
  call.stop();
});

test("toggle does nothing outside Windows", async () => {
  const call = createClaudeCall({ platform: "linux", spawnHelper: () => assert.fail("no helper") });
  assert.deepEqual(await call.toggle(), { ok: false, reason: "unsupported-os" });
});

test("a helper that exits answers the pending click instead of hanging", async () => {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.kill = () => {};
  const call = createClaudeCall({ platform: "win32", spawnHelper: () => child });
  const pending = call.toggle();
  await once(child.stdin, "data");
  child.emit("exit", 1);
  assert.deepEqual(await pending, { ok: false, reason: "helper-exited" });
});

test("warm starts the helper once and a following toggle waits its turn", async () => {
  let spawned = 0;
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.kill = () => {};
  child.stdin.on("data", (chunk) => {
    for (const command of String(chunk).trim().split("\n")) {
      setTimeout(() => child.stdout.write(`${JSON.stringify({ ok: true, action: command })}\n`), 30);
    }
  });
  const call = createClaudeCall({
    platform: "win32",
    spawnHelper: () => {
      spawned += 1;
      return child;
    },
  });
  call.warm();
  call.warm();
  assert.deepEqual(await call.toggle(), { ok: true, action: "toggle" });
  assert.equal(spawned, 1);
});
