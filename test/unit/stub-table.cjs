// One place for the module rules that the unit test loader needs.
//
// `register.js` (sync hooks, Node 22.15+) and `hooks.mjs` (worker based hook,
// older Node) both use this file, so the stub table and the "load as ES module"
// rule cannot drift apart.
//
// It stays CommonJS because `register.js` runs before any import hook exists
// and cannot load an ES module synchronously.

const path = require('node:path');
const { pathToFileURL } = require('node:url');

const HERE = __dirname;

// Bare specifier -> mock file URL. The addon's `@minecraft/*` packages have
// types only, so every import must land on a mock.
const STUBS = {
   '@minecraft/server': pathToFileURL(path.join(HERE, 'mock', 'minecraft-server.js')).href,
   '@minecraft/server-ui': pathToFileURL(path.join(HERE, 'mock', 'minecraft-server-ui.js')).href,
};

const ADDON_DIR = '/behavior_packs/uhcrun-b/scripts/';
const UNIT_DIR = '/test/unit/';

// The repo package.json says `type: commonjs`; the addon scripts and the test
// files are ES modules. Any other `.js` file keeps the default type.
function isEsmTarget(url) {
   const fileUrl = url.split('?')[0];
   if (!fileUrl.endsWith('.js')) return false;
   return fileUrl.includes(ADDON_DIR) || fileUrl.includes(UNIT_DIR);
}

// Test-only module swap: event-stubs.js fills `globalThis.__scriptStubs` so one
// event file can load against spy modules. Empty in normal runs.
function stubbedDataUrl(url) {
   const source = globalThis.__scriptStubs?.[url];
   if (!source) return null;
   return 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
}

module.exports = { STUBS, isEsmTarget, stubbedDataUrl };
