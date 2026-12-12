#!/usr/bin/env node
'use strict';

/**
 * @file Find Script API names in the installed @minecraft type files.
 *
 * This tool reads `node_modules/@minecraft/<module>/index.d.ts`, so the names
 * match the packages in `package.json` exactly. No network is needed.
 *
 *   node test/api.js --list                modules and counts
 *   node test/api.js Player                every member of class Player
 *   node test/api.js Player.teleport       signature and text of one member
 *   node test/api.js --search=teleport     search names and members
 *   node test/api.js --module=server-ui    limit to one module
 *   node test/api.js --limit=100           change the result limit
 *   node test/api.js --json                machine readable result
 *
 * Exit code: 0 = found, 1 = nothing found, 2 = bad arguments.
 *
 * @typedef {Object} Member     One member of a class, interface or enum.
 * @property {string} name      Member name.
 * @property {string} signature Short signature text.
 * @property {string} doc       Doc text, may be empty.
 *
 * @typedef {Object} Declaration One exported name.
 * @property {string} module    Module short name, for example "server".
 * @property {string} version   Package version.
 * @property {string} kind      class, interface, enum, type, function, const.
 * @property {string} name      Exported name.
 * @property {string} signature First declaration line.
 * @property {string} doc       Doc text, may be empty.
 * @property {string[]} bases   Names in `extends` and `implements`.
 * @property {Member[]} members Members; empty for a type alias or a function.
 *
 * @typedef {Object} Options     Parsed command line options.
 * @property {string} query      Name or "Name.member"; empty when none.
 * @property {string} search     Search text; empty when none.
 * @property {string} module     Module filter; empty when none.
 * @property {number} limit      Maximum results to print.
 * @property {boolean} list      Print the module list.
 * @property {boolean} json      Print JSON.
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCOPE_DIR = path.join(ROOT, 'node_modules', '@minecraft');
const DEFAULT_LIMIT = 40;
const MAX_PARSE_BYTES = 40 * 1024 * 1024;
const DOC_LIMIT = 600;

const HELP = [
   'Usage: node test/api.js [name | name.member | options]',
   '',
   '  (no option)         show every member of one class, interface or enum',
   '  name.member         show one member, with signature and text',
   '  --search=TEXT       search exported names and members',
   '  --module=NAME       limit to one module, for example server-ui',
   '  --limit=N           maximum results (default 40)',
   '  --list              list modules, versions and counts',
   '  --json              print JSON',
   '  --help              this text',
   '',
   'Examples:',
   '  node test/api.js Player.teleport',
   '  node test/api.js --search=applyKnockback',
   '  node test/api.js ActionFormData --module=server-ui',
].join('\n');

/* ---------- arguments ---------- */

/**
 * Read the command line.
 * @param {string[]} argv
 * @returns {{help: boolean, options: Options, errors: string[]}}
 */
function parseArgs(argv) {
   const searchArg = argv.find((arg) => arg.startsWith('--search='));
   const moduleArg = argv.find((arg) => arg.startsWith('--module='));
   const limitArg = argv.find((arg) => arg.startsWith('--limit='));
   const rawLimit = limitArg ? limitArg.slice('--limit='.length) : '';
   const limit = rawLimit ? Number(rawLimit) : DEFAULT_LIMIT;

   /** @type {string[]} */
   const errors = [];
   if (searchArg && searchArg === '--search=') errors.push('--search needs text');
   if (moduleArg && moduleArg === '--module=') errors.push('--module needs a name');
   if (!Number.isInteger(limit) || limit < 1) errors.push('--limit needs a whole number of 1 or more');

   const query = argv.find((arg) => !arg.startsWith('--')) || '';

   return {
      help: argv.includes('--help'),
      errors,
      options: {
         query,
         search: searchArg ? searchArg.slice('--search='.length) : '',
         module: moduleArg ? moduleArg.slice('--module='.length) : '',
         limit,
         list: argv.includes('--list'),
         json: argv.includes('--json'),
      },
   };
}

/* ---------- docs text ---------- */

/**
 * Turn a JSDoc block into one short line of text.
 * @param {string[]} lines
 * @returns {string}
 */
function cleanDoc(lines) {
   /** @type {string[]} */
   const kept = [];
   for (const raw of lines) {
      const line = raw.trim().replace(/^\/\*\*/, '').replace(/\*\/$/, '').replace(/^\*\s?/, '');
      if (!line || line.startsWith('@')) continue;
      kept.push(line);
   }
   const text = kept.join(' ').replace(/\s+/g, ' ').trim();
   return text.length > DOC_LIMIT ? text.slice(0, DOC_LIMIT) + '...' : text;
}

/**
 * Doc block that sits directly above a line.
 * @param {string[]} lines
 * @param {number} index
 * @returns {string}
 */
function docAbove(lines, index) {
   let cursor = index - 1;
   while (cursor >= 0 && lines[cursor].trim() === '') cursor--;
   if (cursor < 0 || !lines[cursor].trim().endsWith('*/')) return '';

   const block = [];
   while (cursor >= 0 && !lines[cursor].trim().startsWith('/**')) {
      block.unshift(lines[cursor]);
      cursor--;
   }
   if (cursor >= 0) block.unshift(lines[cursor]);
   return cleanDoc(block);
}

/* ---------- parsing ---------- */

/**
 * Index of the line that closes the block opened on `start`.
 * @param {string[]} lines
 * @param {number} start
 * @returns {number}
 */
function blockEnd(lines, start) {
   let depth = 0;
   for (let index = start; index < lines.length; index++) {
      for (const char of lines[index]) {
         if (char === '{') depth++;
         else if (char === '}') depth--;
      }
      if (depth === 0 && lines[index].includes('}')) return index;
   }
   return lines.length - 1;
}

/**
 * Signature text of a member: the declaration up to the first `;` or `}`.
 * @param {string} line
 * @returns {string}
 */
function shortSignature(line) {
   const text = line.trim().replace(/\s+/g, ' ');
   const cut = text.search(/[;{]/);
   return (cut === -1 ? text : text.slice(0, cut)).trim();
}

/**
 * Members inside a class or interface body.
 * @param {string[]} lines
 * @param {number} from
 * @param {number} to
 * @returns {Member[]}
 */
function classMembers(lines, from, to) {
   /** @type {Member[]} */
   const members = [];
   for (let index = from; index < to; index++) {
      const line = lines[index];
      if (!line || !/^\s{4}\S/.test(line)) continue;
      const text = line.trim();
      if (text.startsWith('*') || text.startsWith('//')) continue;

      const match = text.match(/^(?:static\s+)?(?:readonly\s+)?(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\??\s*[(:<]/);
      if (!match) continue;
      members.push({ name: match[1], signature: shortSignature(text), doc: docAbove(lines, index) });
   }
   return members;
}

/**
 * Members inside an enum body.
 * @param {string[]} lines
 * @param {number} from
 * @param {number} to
 * @returns {Member[]}
 */
function enumMembers(lines, from, to) {
   /** @type {Member[]} */
   const members = [];
   for (let index = from; index < to; index++) {
      const text = lines[index].trim();
      if (!text || text.startsWith('*') || text.startsWith('//')) continue;
      const match = text.match(/^(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$]*))\s*=\s*([^;]+)/);
      if (!match) continue;
      members.push({
         name: match[1] || match[2] || match[3],
         signature: text.replace(/,$/, ''),
         doc: docAbove(lines, index),
      });
   }
   return members;
}

/**
 * Every exported declaration in one type file.
 * @param {string} text
 * @param {string} module
 * @param {string} version
 * @returns {Declaration[]}
 */
function parseModule(text, module, version) {
   const lines = text.split(/\r?\n/);
   /** @type {Declaration[]} */
   const found = [];

   for (let index = 0; index < lines.length; index++) {
      const match = lines[index].match(/^export (?:declare )?(class|interface|enum|type|function|const|let) ([A-Za-z_$][\w$]*)/);
      if (!match) continue;

      const kind = match[1];
      /** @type {Declaration} */
      const entry = {
         module,
         version,
         kind,
         name: match[2],
         signature: shortSignature(lines[index]),
         doc: docAbove(lines, index),
         bases: [],
         members: [],
      };

      if (kind === 'class' || kind === 'interface' || kind === 'enum') {
         const end = blockEnd(lines, index);
         entry.members =
            kind === 'enum' ? enumMembers(lines, index + 1, end) : classMembers(lines, index + 1, end);
         if (kind !== 'enum') entry.bases = baseNames(lines[index]);
      }
      found.push(entry);
   }
   return found;
}

/**
 * Load every installed module.
 * @returns {Declaration[]}
 */
function loadDeclarations() {
   let dirs = [];
   try {
      dirs = fs.readdirSync(SCOPE_DIR, { withFileTypes: true });
   } catch {
      return [];
   }

   /** @type {Declaration[]} */
   const all = [];
   for (const dir of dirs) {
      if (!dir.isDirectory()) continue;
      const folder = path.join(SCOPE_DIR, dir.name);
      const types = path.join(folder, 'index.d.ts');
      if (!fs.existsSync(types)) continue;
      if (fs.statSync(types).size > MAX_PARSE_BYTES) continue;

      let version = '?';
      try {
         version = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')).version || '?';
      } catch {}
      all.push(...parseModule(fs.readFileSync(types, 'utf8'), dir.name, version));
   }
   return all;
}

/* ---------- inheritance ---------- */

/**
 * Names after `extends` and `implements` on a declaration line.
 * @param {string} line
 * @returns {string[]}
 */
function baseNames(line) {
   /** @type {string[]} */
   const names = [];
   for (const key of ['extends', 'implements']) {
      const match = line.match(new RegExp('\\b' + key + '\\s+([^{]+)'));
      if (!match) continue;
      for (const part of match[1].split(',')) {
         const name = part.trim().replace(/<.*$/, '').trim();
         if (/^[A-Za-z_$][\w$]*$/.test(name)) names.push(name);
      }
   }
   return names;
}

/**
 * Add inherited members to every class and interface.
 * @param {Declaration[]} declarations
 * @returns {Declaration[]}
 */
function withInherited(declarations) {
   /** @type {Map<string, Declaration>} */
   const byKey = new Map();
   for (const entry of declarations) {
      const key = entry.module + '::' + entry.name;
      if (!byKey.has(key)) byKey.set(key, entry);
   }

   /** @type {Map<string, Member[]>} */
   const done = new Map();

   /**
    * @param {Declaration} entry
    * @param {Set<string>} stack
    * @returns {Member[]}
    */
   const resolve = (entry, stack) => {
      const key = entry.module + '::' + entry.name;
      const cached = done.get(key);
      if (cached) return cached;
      if (stack.has(key)) return entry.members.slice();

      const next = new Set(stack);
      next.add(key);
      /** @type {Member[]} */
      const merged = entry.members.slice();
      const names = new Set(merged.map((member) => member.name));

      for (const base of entry.bases) {
         const parent = byKey.get(entry.module + '::' + base);
         if (!parent) continue;
         for (const member of resolve(parent, next)) {
            if (names.has(member.name)) continue;
            names.add(member.name);
            merged.push(member);
         }
      }

      done.set(key, merged);
      return merged;
   };

   for (const entry of declarations) {
      if (entry.kind === 'class' || entry.kind === 'interface') entry.members = resolve(entry, new Set());
   }
   return declarations;
}

/* ---------- output ---------- */

/**
 * Keep only declarations of the chosen module.
 * @param {Declaration[]} all
 * @param {string} module
 * @returns {Declaration[]}
 */
function pickModule(all, module) {
   return module ? all.filter((entry) => entry.module === module) : all;
}

/**
 * Print one declaration with its members.
 * @param {Declaration} entry
 * @param {number} limit
 * @returns {void}
 */
function printDeclaration(entry, limit) {
   console.log('== ' + entry.module + ' ' + entry.kind + ' ' + entry.name + ' (' + entry.version + ')');
   if (entry.doc) console.log('   ' + entry.doc);
   if (!entry.members.length) {
      console.log('   ' + entry.signature);
      return;
   }

   console.log('   Members (' + entry.members.length + '):');
   for (const member of entry.members.slice(0, limit)) {
      console.log('   ' + member.signature);
      if (member.doc) console.log('      ' + member.doc);
   }
   if (entry.members.length > limit) console.log('   ... and ' + (entry.members.length - limit) + ' more');
}

/**
 * Print one member of one declaration.
 * @param {Declaration} entry
 * @param {Member} member
 * @returns {void}
 */
function printMember(entry, member) {
   console.log('== ' + entry.module + ' ' + entry.kind + ' ' + entry.name + '.' + member.name);
   console.log('   ' + member.signature);
   if (member.doc) console.log('   ' + member.doc);
}

/* ---------- main ---------- */

/**
 * Run one query.
 * @returns {number} process exit code
 */
function main() {
   const { help, options, errors } = parseArgs(process.argv.slice(2));
   if (help) {
      console.log(HELP);
      return 0;
   }
   if (errors.length) {
      for (const message of errors) console.error(message);
      return 2;
   }

   const all = withInherited(pickModule(loadDeclarations(), options.module));
   if (!all.length) {
      console.error('No @minecraft type files found. Run: npm install');
      return 2;
   }

   if (options.list) {
      /** @type {Map<string, {version: string, classes: number, enums: number, other: number}>} */
      const modules = new Map();
      for (const entry of all) {
         if (!modules.has(entry.module)) modules.set(entry.module, { version: entry.version, classes: 0, enums: 0, other: 0 });
         const row = modules.get(entry.module);
         if (entry.kind === 'enum') row.enums++;
         else if (entry.kind === 'class' || entry.kind === 'interface') row.classes++;
         else row.other++;
      }
      for (const [name, row] of [...modules].sort()) {
         console.log(
            name.padEnd(18) + ' ' + row.version.padEnd(30) + ' ' + row.classes + ' class/interface, ' +
               row.enums + ' enum, ' + row.other + ' other',
         );
      }
      return 0;
   }

   if (options.search) {
      const needle = options.search.toLowerCase();
      /** @type {Array<{entry: Declaration, member: Member|null}>} */
      const hits = [];
      for (const entry of all) {
         if (entry.name.toLowerCase().includes(needle)) hits.push({ entry, member: null });
         for (const member of entry.members) {
            if (member.name.toLowerCase().includes(needle) || member.signature.toLowerCase().includes(needle)) {
               hits.push({ entry, member });
            }
         }
      }

      if (options.json) {
         console.log(
            JSON.stringify(
               hits.slice(0, options.limit).map((hit) => ({
                  module: hit.entry.module,
                  kind: hit.entry.kind,
                  name: hit.entry.name + (hit.member ? '.' + hit.member.name : ''),
                  signature: hit.member ? hit.member.signature : hit.entry.signature,
               })),
               null,
               2,
            ),
         );
      } else {
         for (const hit of hits.slice(0, options.limit)) {
            const label = hit.entry.name + (hit.member ? '.' + hit.member.name : '');
            console.log(hit.entry.module.padEnd(18) + ' ' + label.padEnd(36) + ' ' + (hit.member ? hit.member.signature : hit.entry.signature));
         }
         console.log(hits.length + ' hit(s)' + (hits.length > options.limit ? ', showing ' + options.limit : ''));
      }
      return hits.length ? 0 : 1;
   }

   if (!options.query) {
      console.log(HELP);
      return 2;
   }

   const dot = options.query.indexOf('.');
   const name = dot === -1 ? options.query : options.query.slice(0, dot);
   const memberName = dot === -1 ? '' : options.query.slice(dot + 1);
   const entries = all.filter((entry) => entry.name === name);

   if (!entries.length) {
      console.error('Not found: ' + name + '. Try: node test/api.js --search=' + name);
      return 1;
   }

   if (!memberName) {
      for (const entry of entries) printDeclaration(entry, options.limit);
      return 0;
   }

   /** @type {Array<{entry: Declaration, member: Member}>} */
   const members = [];
   for (const entry of entries) {
      for (const member of entry.members) if (member.name === memberName) members.push({ entry, member });
   }
   if (!members.length) {
      console.error('No member "' + memberName + '" in ' + name + '. Try: node test/api.js ' + name);
      return 1;
   }
   for (const hit of members) printMember(hit.entry, hit.member);
   return 0;
}

process.exit(main());
