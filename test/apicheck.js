#!/usr/bin/env node
'use strict';

/**
 * @file Check API names used in the add-on against the npm type definitions.
 *
 * Version source: https://solightzz.github.io/bedrocknpm/ (npm registry).
 * The Stable Beta build is used. If it does not exist, Stable is used.
 *
 *   node test/apicheck.js              installed package, else registry
 *   node test/apicheck.js --stable     Stable only
 *   node test/apicheck.js --refresh    download the .d.ts again
 *   node test/apicheck.js --path=DIR   folder to check
 *   node test/apicheck.js --json       machine readable result
 *   node test/apicheck.js --help       this text
 *
 * The installed `node_modules/@minecraft/server/index.d.ts` is read first, so
 * the check normally needs no network. Without it, the Stable Beta (or Stable)
 * package is downloaded and kept in `test/bedrocknpm-data/`.
 *
 * Two kinds of name are checked:
 *   1. `gameRules.NAME`  — must be a property of class GameRules.
 *   2. `EnumName.MEMBER` — must be a member of that enum.
 *
 * Exit code: 0 = no problem, 1 = unknown name found, 2 = setup problem.
 *
 * @typedef {Object} Finding  One unknown name.
 * @property {string} file    Path of the script.
 * @property {number} line    1-based line number.
 * @property {string} text    The matched code.
 * @property {string} reason  Why it is reported.
 *
 * @typedef {Object} Options  Parsed command line options.
 * @property {boolean} stable  Force the Stable build.
 * @property {boolean} refresh Download the type file again.
 * @property {boolean} json    Print JSON.
 * @property {string} dir      Folder that holds the scripts.
 *
 * @typedef {Object} Api      Names ready for the check.
 * @property {string} version Chosen package version.
 * @property {string} channel "Stable Beta" or "Stable".
 * @property {Map<string, Set<string>>} classes Class member names.
 * @property {Map<string, Set<string>>} enums   Enum member names.
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_DIR = path.join(ROOT, 'behavior_packs', 'uhcrun-b', 'scripts');
const CACHE_DIR = path.join(__dirname, 'bedrocknpm-data');
const LOCAL_DIR = path.join(ROOT, 'node_modules', '@minecraft', 'server');
const REGISTRY = 'https://registry.npmjs.org/@minecraft/server';
const PACKAGE_TGZ = 'https://registry.npmjs.org/@minecraft/server/-/server-';
const FETCH_TIMEOUT_MS = 20000;
const SKIP_NAMES = new Set(['node_modules', '.git']);

const STABLE_RE = /^\d+\.\d+\.\d+$/;
const STABLE_BETA_RE = /^\d+\.\d+\.\d+.*stable$/;

const HELP = [
   'Usage: node test/apicheck.js [options]',
   '',
   '  --stable      force the Stable build (default: Stable Beta, else Stable)',
   '  --refresh     ignore node_modules and download the type file again',
   '  --path=DIR    folder to check (default: behavior_packs/uhcrun-b/scripts)',
   '  --json        print JSON',
   '  --help        this text',
].join('\n');

const GAME_RULE_RE = /gameRules\s*\.\s*([A-Za-z_$][\w$]*)/g;
const ENUM_RE = /\b([A-Z][A-Za-z0-9_]*)\s*\.\s*([A-Za-z_$][\w$]*)\b/g;

/* ---------- arguments ---------- */

/**
 * Read the command line.
 * @param {string[]} argv
 * @returns {{help: boolean, options: Options, errors: string[]}}
 */
function parseArgs(argv) {
   const pathArg = argv.find((arg) => arg.startsWith('--path='));
   const rawPath = pathArg ? pathArg.slice('--path='.length) : '';
   /** @type {string[]} */
   const errors = [];
   if (pathArg && !rawPath) errors.push('--path needs a folder');

   return {
      help: argv.includes('--help'),
      errors,
      options: {
         stable: argv.includes('--stable'),
         refresh: argv.includes('--refresh'),
         json: argv.includes('--json'),
         dir: rawPath ? path.resolve(ROOT, rawPath) : DEFAULT_DIR,
      },
   };
}

/* ---------- version lookup ---------- */

/**
 * Pick the highest version that matches one rule.
 * @param {string[]} versions
 * @param {RegExp} rule
 * @returns {string|null}
 */
function highest(versions, rule) {
   const picked = versions.filter((version) => rule.test(version));
   return picked.length ? picked[picked.length - 1] : null;
}

/**
 * Ask the registry for the newest Stable Beta, else the newest Stable.
 * @param {boolean} forceStable
 * @returns {Promise<{version: string, channel: string}>}
 */
async function resolveVersion(forceStable) {
   const response = await fetchJson(REGISTRY);
   const versions = Object.keys(response.versions || {});
   if (!versions.length) throw new Error('registry returned no versions');

   if (!forceStable) {
      const beta = highest(versions, STABLE_BETA_RE);
      if (beta) return { version: beta, channel: 'Stable Beta' };
   }
   const stable = highest(versions, STABLE_RE);
   if (stable) return { version: stable, channel: 'Stable' };
   throw new Error('no Stable or Stable Beta version found');
}

/**
 * GET a URL as JSON, with a timeout.
 * @param {string} url
 * @returns {Promise<any>}
 */
async function fetchJson(url) {
   return JSON.parse((await fetchBuffer(url)).toString('utf8'));
}

/**
 * GET a URL as bytes, with a timeout.
 * @param {string} url
 * @returns {Promise<Buffer>}
 */
async function fetchBuffer(url) {
   const controller = new AbortController();
   const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
   try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error('HTTP ' + response.status + ' for ' + url);
      return Buffer.from(await response.arrayBuffer());
   } finally {
      clearTimeout(timer);
   }
}

/* ---------- type file ---------- */

/**
 * Read one file from a gzip tar archive.
 * @param {Buffer} gz  The .tgz bytes.
 * @param {string} wanted Entry name, for example "package/index.d.ts".
 * @returns {string}
 */
function readTarEntry(gz, wanted) {
   const tar = zlib.gunzipSync(gz);
   let offset = 0;
   while (offset + 512 <= tar.length) {
      const name = tar.toString('utf8', offset, offset + 100).replace(/\0.*$/, '');
      if (!name) break;
      const sizeText = tar.toString('utf8', offset + 124, offset + 136).replace(/[^0-7]/g, '');
      const size = sizeText ? parseInt(sizeText, 8) : 0;
      const start = offset + 512;
      if (name === wanted) return tar.toString('utf8', start, start + size);
      offset = start + Math.ceil(size / 512) * 512;
   }
   throw new Error('no ' + wanted + ' in the archive');
}

/**
 * Return the cached type file, or download it.
 * @param {string} version
 * @param {boolean} refresh
 * @returns {Promise<string>} The text of index.d.ts.
 */
async function loadTypes(version, refresh) {
   const file = path.join(CACHE_DIR, 'server-' + version + '.d.ts');
   if (!refresh && fs.existsSync(file)) return fs.readFileSync(file, 'utf8');

   const gz = await fetchBuffer(PACKAGE_TGZ + version + '.tgz');
   const text = readTarEntry(gz, 'package/index.d.ts');
   fs.mkdirSync(CACHE_DIR, { recursive: true });
   fs.writeFileSync(file, text);
   return text;
}

/**
 * The type file installed by `npm install`.
 * @returns {{version: string, text: string}|null}
 */
function localTypes() {
   const file = path.join(LOCAL_DIR, 'index.d.ts');
   if (!fs.existsSync(file)) return null;

   let version = '';
   try {
      version = JSON.parse(fs.readFileSync(path.join(LOCAL_DIR, 'package.json'), 'utf8')).version || '';
   } catch {
      version = '';
   }
   return { version: version || 'installed', text: fs.readFileSync(file, 'utf8') };
}

/**
 * Find the newest cached type file. Used when the network is down.
 * @returns {string|null}
 */
function cachedTypes() {
   let files = [];
   try {
      files = fs.readdirSync(CACHE_DIR);
   } catch {
      return null;
   }
   const picked = files.filter((file) => file.startsWith('server-') && file.endsWith('.d.ts')).sort().pop();
   if (!picked) return null;
   return path.join(CACHE_DIR, picked);
}

/* ---------- parsing ---------- */

/**
 * Lines of one `export class Name {` or `export enum Name {` block.
 * @param {string[]} lines
 * @param {string} kind  "class" or "enum"
 * @returns {Map<string, string[]>}
 */
function blocksOf(lines, kind) {
   /** @type {Map<string, string[]>} */
   const blocks = new Map();
   const start = new RegExp('^export ' + kind + ' ([A-Za-z_$][\\w$]*)[^\\{]*\\{');
   for (let index = 0; index < lines.length; index++) {
      const match = lines[index].match(start);
      if (!match) continue;

      const body = [];
      for (let inner = index + 1; inner < lines.length; inner++) {
         if (lines[inner] === '}') break;
         body.push(lines[inner]);
      }
      blocks.set(match[1], body);
   }
   return blocks;
}

/**
 * Property and method names inside a class body.
 * @param {string[]} body
 * @returns {Set<string>}
 */
function classMembers(body) {
   /** @type {Set<string>} */
   const names = new Set();
   for (const raw of body) {
      const line = raw.trim();
      if (!line || line.startsWith('*') || line.startsWith('/') || line.startsWith('//')) continue;
      if (line.startsWith('private') || line.startsWith('protected') || line.startsWith('constructor')) continue;

      const match = line.match(/^(?:static\s+)?(?:readonly\s+)?(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*[?(:<]/);
      if (match) names.add(match[1]);
   }
   return names;
}

/**
 * Member names inside an enum body.
 * @param {string[]} body
 * @returns {Set<string>}
 */
function enumMembers(body) {
   /** @type {Set<string>} */
   const names = new Set();
   for (const raw of body) {
      // Some members are quoted, for example `'void' = 'void'`.
      const match = raw.trim().match(/^(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$]*))\s*=/);
      if (match) names.add(match[1] || match[2] || match[3]);
   }
   return names;
}

/**
 * Build the name sets from the type file text.
 * @param {string} text
 * @returns {{classes: Map<string, Set<string>>, enums: Map<string, Set<string>>}}
 */
function parseTypes(text) {
   const lines = text.split(/\r?\n/);
   /** @type {Map<string, Set<string>>} */
   const classes = new Map();
   /** @type {Map<string, Set<string>>} */
   const enums = new Map();

   for (const [name, body] of blocksOf(lines, 'class')) classes.set(name, classMembers(body));
   for (const [name, body] of blocksOf(lines, 'enum')) enums.set(name, enumMembers(body));

   return { classes, enums };
}

/* ---------- scripts ---------- */

/**
 * List every .js file under one folder.
 * @param {string} dir
 * @returns {string[]}
 */
function listScripts(dir) {
   /** @type {string[]} */
   const found = [];
   /** @type {string[]} */
   const queue = [dir];
   while (queue.length) {
      const current = queue.pop();
      let entries = [];
      try {
         entries = fs.readdirSync(current, { withFileTypes: true });
      } catch {
         continue;
      }
      for (const entry of entries) {
         if (SKIP_NAMES.has(entry.name) || entry.name.startsWith('.')) continue;
         const full = path.join(current, entry.name);
         if (entry.isDirectory()) queue.push(full);
         else if (entry.name.endsWith('.js')) found.push(full);
      }
   }
   return found.sort();
}

/**
 * Check one file and add every problem to `findings`.
 * @param {string} file
 * @param {Map<string, Set<string>>} classes
 * @param {Map<string, Set<string>>} enums
 * @param {Finding[]} findings
 * @returns {void}
 */
function checkFile(file, classes, enums, findings) {
   let text = '';
   try {
      text = fs.readFileSync(file, 'utf8');
   } catch {
      return;
   }

   const gameRules = classes.get('GameRules');
   const lines = text.split(/\r?\n/);
   for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const raw = path.relative(ROOT, file).split(path.sep).join('/');
      const relative = raw.startsWith('..') ? file.split(path.sep).join('/') : raw;

      GAME_RULE_RE.lastIndex = 0;
      let match;
      while ((match = GAME_RULE_RE.exec(line)) !== null) {
         if (gameRules && gameRules.has(match[1])) continue;
         findings.push({
            file: relative,
            line: index + 1,
            text: match[0],
            reason: 'class GameRules has no property "' + match[1] + '"',
         });
      }

      ENUM_RE.lastIndex = 0;
      while ((match = ENUM_RE.exec(line)) !== null) {
         const members = enums.get(match[1]);
         if (!members || members.has(match[2])) continue;
         findings.push({
            file: relative,
            line: index + 1,
            text: match[0],
            reason: 'enum ' + match[1] + ' has no member "' + match[2] + '"',
         });
      }
   }
}

/* ---------- main ---------- */

/**
 * Run the check.
 * @returns {Promise<number>} process exit code
 */
async function main() {
   const { help, options, errors } = parseArgs(process.argv.slice(2));
   if (help) {
      console.log(HELP);
      return 0;
   }
   if (errors.length) {
      for (const message of errors) console.error(message);
      return 2;
   }
   if (!fs.existsSync(options.dir) || !fs.statSync(options.dir).isDirectory()) {
      console.error('Not a folder: ' + options.dir);
      return 2;
   }

   let version = '';
   let channel = '';
   let text = '';

   const local = options.refresh ? null : localTypes();
   const localIsBeta = !!local && STABLE_BETA_RE.test(local.version);
   const localFits = !!local && (!options.stable || !localIsBeta);

   if (local && localFits) {
      version = local.version;
      channel = localIsBeta ? 'Stable Beta' : 'Stable';
      text = local.text;
   } else {
      try {
         const picked = await resolveVersion(options.stable);
         version = picked.version;
         channel = picked.channel;
         text = await loadTypes(version, options.refresh);
      } catch (error) {
         const cached = cachedTypes();
         if (!cached) {
            console.error('Cannot read @minecraft/server types: ' + error.message);
            return 2;
         }
         version = path.basename(cached, '.d.ts').replace('server-', '');
         channel = 'cached';
         text = fs.readFileSync(cached, 'utf8');
         console.error('Network failed (' + error.message + '), using cached ' + version);
      }
   }

   const { classes, enums } = parseTypes(text);
   if (!classes.has('GameRules')) {
      console.error('GameRules not found in the type file for ' + version);
      return 2;
   }

   const files = listScripts(options.dir);
   /** @type {Finding[]} */
   const findings = [];
   for (const file of files) checkFile(file, classes, enums, findings);

   if (options.json) {
      console.log(
         JSON.stringify(
            { version, channel, files: files.length, gameRules: classes.get('GameRules').size, enums: enums.size, findings },
            null,
            2,
         ),
      );
   } else {
      for (const finding of findings) {
         console.log(finding.file + ':' + finding.line + '  ' + finding.text + '  ->  ' + finding.reason);
      }
      console.log(
         'Checked ' + files.length + ' file(s) against @minecraft/server ' + version + ' (' + channel + '): ' +
            classes.get('GameRules').size + ' GameRules properties, ' + enums.size + ' enum(s).',
      );
      if (findings.length) console.log(findings.length + ' unknown name(s).');
      else console.log('OK: no unknown name.');
   }

   return findings.length ? 1 : 0;
}

main().then(
   (code) => process.exit(code),
   (error) => {
      console.error('Error: ' + (error && error.message ? error.message : error));
      process.exit(2);
   },
);
