import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { build } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

// The main process imports the resolver from source. A module missing from the
// package breaks the agent bus in the installed app only: `npm run desktop`
// still finds the file on disk.
test('everything the command resolver imports is packaged', () => {
  const seen = new Set();
  const queue = ['src/lib/stageCommands.js'];
  while (queue.length > 0) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    assert.ok(build.files.includes(file), `${file} is missing from build.files in package.json`);
    const code = fs.readFileSync(path.join(root, file), 'utf8');
    for (const [, target] of code.matchAll(/^(?:import|export|\}) [^;]*?from '(\.[^']+)'/gm)) {
      queue.push(path.posix.join(path.posix.dirname(file), target));
    }
  }
  assert.ok(seen.size > 1);
});
