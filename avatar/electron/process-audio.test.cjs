"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  createProcessAudio,
  parseWindowHandle,
  supportsProcessLoopback,
} = require("./process-audio.cjs");

test("parseWindowHandle reads the HWND from a window source id", () => {
  assert.equal(parseWindowHandle("window:132538:0"), 132538);
  assert.equal(parseWindowHandle("screen:0:0"), null);
  assert.equal(parseWindowHandle("window:abc:0"), null);
  assert.equal(parseWindowHandle("window:0:0"), null);
  assert.equal(parseWindowHandle(null), null);
});

test("supportsProcessLoopback needs Windows build 20348+", () => {
  assert.equal(supportsProcessLoopback("win32", "10.0.22631"), true);
  assert.equal(supportsProcessLoopback("win32", "10.0.20348"), true);
  assert.equal(supportsProcessLoopback("win32", "10.0.19045"), false);
  assert.equal(supportsProcessLoopback("linux", "6.8.0"), false);
});

function fakeAddon(log) {
  return {
    LoopbackCapture: class {
      start(pid, callback) {
        log.push(["start", pid]);
        callback(Buffer.alloc(4));
      }
      stop() {
        log.push(["stop"]);
      }
    },
  };
}

const win11 = { platform: "win32", release: "10.0.22631" };

test("start captures the window's process and stops the previous capture", async () => {
  const log = [];
  const chunks = [];
  const audio = createProcessAudio({
    ...win11,
    loadAddon: () => fakeAddon(log),
    findProcessId: async (handle) => handle + 1,
  });

  assert.deepEqual(await audio.start("window:100:0", (c) => chunks.push(c)), { ok: true, pid: 101 });
  assert.deepEqual(await audio.start("window:200:0", () => {}), { ok: true, pid: 201 });
  audio.stop();
  audio.stop();

  assert.deepEqual(log, [["start", 101], ["stop"], ["start", 201], ["stop"]]);
  assert.equal(chunks.length, 1);
});

test("start reports why it cannot isolate the app, so the window can fall back", async () => {
  const addon = () => fakeAddon([]);
  const found = async () => 42;

  const oldWindows = createProcessAudio({ platform: "win32", release: "10.0.19045", loadAddon: addon, findProcessId: found });
  assert.deepEqual(await oldWindows.start("window:1:0", () => {}), { ok: false, reason: "unsupported-os" });

  const screen = createProcessAudio({ ...win11, loadAddon: addon, findProcessId: found });
  assert.deepEqual(await screen.start("screen:0:0", () => {}), { ok: false, reason: "not-a-window" });

  const noModule = createProcessAudio({
    ...win11,
    loadAddon: () => {
      throw new Error("Cannot find module");
    },
    findProcessId: found,
  });
  assert.deepEqual(await noModule.start("window:1:0", () => {}), { ok: false, reason: "module-missing" });

  const noProcess = createProcessAudio({ ...win11, loadAddon: addon, findProcessId: async () => null });
  assert.deepEqual(await noProcess.start("window:1:0", () => {}), { ok: false, reason: "process-not-found" });
});
