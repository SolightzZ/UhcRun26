// Entry point for `node --import ./test/unit/register.js`.
// package.json sets `type: commonjs`, so this file stays CommonJS.
//
// Node 22.15+ has `registerHooks`: it runs the resolve hook in the main thread,
// so it is ~1.6x faster for the addon's import graph than the worker based
// `register()`. Older Node falls back to ./hooks.mjs.
//
// The stub table and the module format rule live in ./stub-table.cjs so this
// file and ./hooks.mjs cannot drift apart.

const { register, registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const { STUBS, isEsmTarget, stubbedDataUrl } = require('./stub-table.cjs');

const HERE = pathToFileURL(__filename).href;

if (typeof registerHooks === 'function') {
   registerHooks({
      resolve(specifier, context, nextResolve) {
         if (STUBS[specifier]) {
            return { url: STUBS[specifier], format: 'module', shortCircuit: true };
         }
         const resolved = nextResolve(specifier, context);
         const dataUrl = stubbedDataUrl(resolved.url);
         if (dataUrl) {
            return { url: dataUrl, format: 'module', shortCircuit: true };
         }
         if (isEsmTarget(resolved.url)) {
            return { ...resolved, format: 'module' };
         }
         return resolved;
      },
   });
} else {
   register('./hooks.mjs', HERE);
}
