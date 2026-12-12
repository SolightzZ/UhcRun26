// Swap a script module for a spy while one event file loads.
//
// The resolve hooks in register.js / hooks.mjs read `globalThis.__scriptStubs`
// (file URL -> module source) and answer that import with a data: URL. The
// event file then only sees the spy, so a test can see exactly which feature
// it calls and with which argument.

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPTS_ROOT = fileURLToPath(new URL('../../behavior_packs/uhcrun-b/scripts/', import.meta.url));

/** File URL of a script, relative to `scripts/`; e.g. `events/world-playerSpawn.js`. */
export function scriptUrl(relPath) {
   return pathToFileURL(path.resolve(SCRIPTS_ROOT, relPath)).href;
}

// A module that records every call. `named` lists the exported functions the
// event file imports; `default` adds a proxy whose methods all record.
function spySource(relPath, dep) {
   const lines = [
      `const MODULE = ${JSON.stringify(relPath)};`,
      'function record(fn, args) {',
      '   (globalThis.__eventCalls ??= []).push({ module: MODULE, fn, args });',
      '}',
   ];
   for (const name of dep.named ?? []) {
      lines.push(`export function ${name}(...args) { record(${JSON.stringify(name)}, args); }`);
   }
   if (dep.default) {
      lines.push(
         'export default new Proxy({}, {',
         '   get(_target, prop) {',
         "      if (typeof prop !== 'string') return undefined;",
         '      return (...args) => record(prop, args);',
         '   },',
         '});',
      );
   }
   return lines.join('\n');
}

let caseId = 0;

/**
 * Load one event file with the given modules replaced by spies.
 * @param {string} file event file name, e.g. `world-itemUse.js`
 * @param {Record<string, { named?: string[], default?: boolean }>} stubs
 *        script path (from `scripts/`) -> the exports to record
 * @returns {Promise<Array<{ module: string, fn: string, args: unknown[] }>>} live call list
 */
export async function loadEvent(file, stubs = {}) {
   globalThis.__eventCalls = [];
   const table = {};
   for (const [relPath, dep] of Object.entries(stubs)) {
      table[scriptUrl(relPath)] = spySource(relPath, dep);
   }
   globalThis.__scriptStubs = table;
   try {
      // The query makes Node load a fresh module instance for every case, so
      // each case can use a different stub table.
      await import(scriptUrl('events/' + file) + '?case=' + caseId++);
   } finally {
      // Resolution happens during the import, so the table can go now and the
      // next plain import in this file gets the real module.
      globalThis.__scriptStubs = {};
   }
   return globalThis.__eventCalls;
}

/** Readable labels, e.g. `plugin/axe/Controller.js#onPlayerBreakBlock`. */
export function labels(calls) {
   return calls.map((call) => call.module + '#' + call.fn);
}
