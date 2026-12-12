// Node module resolve hook for unit tests, used when `registerHooks` is not
// available (Node < 22.15).
//
// The addon scripts use `import ... from '@minecraft/server'`, which has no
// JavaScript entry in node_modules (types only). This hook maps that specifier
// to the stub in ./mock/minecraft-server.js and makes the addon's `.js` files
// load as ES modules (the repo package.json says `type: commonjs`).
//
// The stub table and the module format rule live in ./stub-table.cjs so this
// file and ./register.js cannot drift apart.

import stubTable from './stub-table.cjs';

const { STUBS, isEsmTarget, stubbedDataUrl } = stubTable;

export async function resolve(specifier, context, nextResolve) {
   if (STUBS[specifier]) {
      return { url: STUBS[specifier], format: 'module', shortCircuit: true };
   }

   const resolved = await nextResolve(specifier, context);
   const dataUrl = stubbedDataUrl(resolved.url);
   if (dataUrl) {
      return { url: dataUrl, format: 'module', shortCircuit: true };
   }

   if (isEsmTarget(resolved.url)) {
      return { ...resolved, format: 'module' };
   }

   return resolved;
}
