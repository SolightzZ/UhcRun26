import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// A cold load of main.js pulls all 127 addon scripts. This test guards that
// number: a new heavy module or a slow top-level loop shows up as a jump in ms.
//
// The load runs in child processes so `main.js` is not cached by this test file,
// and the fastest of 3 runs is used so parallel test files do not inflate the
// number. Budget = ~3x the current cold load (~350 ms), so a busy machine
// passes, but a real regression still fails. 5 runs: a slow disk or a scan of
// the new files hit every cold run once (2881 ms was measured on a first run),
// so more samples lower the chance that all of them are slow.
const LOAD_BUDGET_MS = 1200;
const RUNS = 5;

const HERE = import.meta.dirname;
const REGISTER = pathToFileURL(path.join(HERE, 'register.js')).href;
const MAIN = pathToFileURL(path.join(HERE, '../../behavior_packs/uhcrun-b/scripts/main.js')).href;

const SCRIPT = [
   'const start = performance.now();',
   `await import(${JSON.stringify(MAIN)});`,
   'process.stdout.write((performance.now() - start).toFixed(1));',
].join('\n');

function measureOnce() {
   const result = spawnSync(process.execPath, ['--import', REGISTER, '--input-type=module', '--eval', SCRIPT], {
      encoding: 'utf8',
   });
   if (result.status !== 0) {
      throw new Error('load failed: ' + (result.stderr || result.error?.message || 'unknown error'));
   }
   const ms = Number(result.stdout.trim());
   if (!Number.isFinite(ms)) throw new Error('bad measurement: ' + JSON.stringify(result.stdout));
   return ms;
}

test('main.js cold load stays under the time budget', (t) => {
   const samples = [];
   for (let run = 0; run < RUNS; run++) samples.push(measureOnce());

   const fastest = Math.min(...samples);
   const slowest = Math.max(...samples);
   t.diagnostic(
      'main.js load: ' + fastest.toFixed(1) + ' ms (runs: ' + samples.map((ms) => ms.toFixed(1)).join(', ') + ')',
   );

   assert.ok(
      fastest < LOAD_BUDGET_MS,
      'main.js cold load took ' + fastest.toFixed(1) + ' ms (budget ' + LOAD_BUDGET_MS + ' ms, slowest ' + slowest.toFixed(1) + ' ms). ' +
         'A new module or heavy top-level work made the addon load slower.',
   );
});
