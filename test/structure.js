#!/usr/bin/env node
'use strict';

/**
 * @file Print a folder tree of a project folder.
 *
 *   node test/structure.js                          project overview
 *   node test/structure.js resource_packs           one folder
 *   node test/structure.js test --files --size      files only, with size
 *
 * The tool is read-only and offline: it needs no AbortController, no streaming
 * download and no worker thread. The only async work is file system I/O, which
 * runs on libuv's thread pool, so `await` already keeps the main thread free.
 *
 * @typedef {Object} Entry      One folder item, ready to print.
 * @property {string} name      File or folder name.
 * @property {boolean} isDir    True for a folder.
 * @property {number} bytes     File size; 0 for a folder or an unreadable file.
 *
 * @typedef {Object} Totals     Counts for one report.
 * @property {number} files     Files counted.
 * @property {number} dirs      Folders counted.
 * @property {number} bytes     Bytes counted.
 *
 * @typedef {Object} Options    Parsed command line options.
 * @property {number} depth     How many levels to print.
 * @property {boolean} dirs     Show folders.
 * @property {boolean} files    Show files.
 * @property {boolean} size     Show file size.
 * @property {boolean} fullPath Show the path of each entry.
 * @property {string|null} target Folder to read; null means the project root.
 */

const fsp = require('node:fs/promises');
const fs = require('node:fs');
const path = require('node:path');

// A closed pipe (for example `| head`) must end the run, not crash it.
process.stdout.on('error', (error) => {
   if (/** @type {NodeJS.ErrnoException} */ (error).code === 'EPIPE') process.exit(0);
   throw error;
});

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_DEPTH = 3;
const ROOT_DEPTH = 1;
const OVERVIEW_DEPTH = 3;
const STAT_CONCURRENCY = 16;
const OVERVIEW_FOLDERS = ['behavior_packs', 'resource_packs', 'test'];
const SKIP_NAMES = new Set(['.agents', 'db', '.cloud-attachments', 'node_modules', '.git']);

const HELP = [
   'Usage: node test/structure.js [path] [options]',
   '',
   '  path          folder to read (default: project root)',
   '  --depth=N     how deep to go (default 3, project root 1)',
   '  --size        show file size',
   '  --dirs        folders only',
   '  --files       files only',
   '  --all         folders and files (default)',
   '  --path        show the folder path of each entry',
   '  --help        this text',
].join('\n');

/* ---------- helpers ---------- */

/**
 * Turn a byte count into a short human string.
 * @param {number} bytes
 * @returns {string}
 */
function formatBytes(bytes) {
   if (bytes < 1024) return bytes + ' B';
   if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + ' KB';
   if (bytes < 1024 ** 3) return (bytes / 1024 ** 2).toFixed(1) + ' MB';
   return (bytes / 1024 ** 3).toFixed(1) + ' GB';
}

/**
 * Replace Windows separators with "/" so output is the same everywhere.
 * @param {string} value
 * @returns {string}
 */
function toPosix(value) {
   return value.split(path.sep).join('/');
}

/**
 * Run `task` over `items`, at most `limit` at a time.
 * @template T, R
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T) => Promise<R>} task
 * @returns {Promise<R[]>}
 */
async function mapLimit(items, limit, task) {
   const results = new Array(items.length);
   let next = 0;
   const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
         const index = next++;
         results[index] = await task(items[index]);
      }
   });
   await Promise.all(workers);
   return results;
}

/* ---------- arguments ---------- */

/**
 * Parse `--depth=N` and reject values that are not a positive whole number.
 * @param {string|null} raw
 * @returns {number|null} depth, or null when the value is invalid
 */
function parseDepth(raw) {
   if (raw === null) return DEFAULT_DEPTH;
   const value = Number(raw);
   if (!Number.isInteger(value) || value < 1) return null;
   return value;
}

/**
 * Read the command line. Options with no value are boolean switches.
 * @param {string[]} argv
 * @returns {{help: boolean, options: Options, errors: string[]}}
 */
function parseArgs(argv) {
   const switches = new Set(argv.filter((arg) => arg.startsWith('--') && !arg.includes('=')));
   const depthArg = argv.find((arg) => arg.startsWith('--depth='));
   const rawDepth = depthArg ? depthArg.slice('--depth='.length) : null;
   const depth = parseDepth(rawDepth);

   /** @type {string[]} */
   const errors = [];
   if (depth === null) errors.push('Invalid --depth: use a whole number of 1 or more, got "' + rawDepth + '"');

   const showFiles = switches.has('--files') || !switches.has('--dirs');
   const showDirs = switches.has('--dirs') || !switches.has('--files');

   /** @type {Options} */
   const options = {
      depth: depth ?? DEFAULT_DEPTH,
      dirs: showDirs,
      files: showFiles,
      size: switches.has('--size'),
      fullPath: switches.has('--path'),
      target: argv.find((arg) => !arg.startsWith('--')) ?? null,
   };

   return { help: switches.has('--help'), options, errors };
}

/**
 * Find the folder to read: current working folder first, then project root.
 * @param {string|null} target
 * @returns {string|null}
 */
function resolveTarget(target) {
   if (!target) return null;
   for (const base of [process.cwd(), ROOT]) {
      const candidate = path.resolve(base, target);
      if (fs.existsSync(candidate)) return candidate;
   }
   return null;
}

/* ---------- file system ---------- */

/**
 * Read one folder and sort folders first. Folders stay in the list even when
 * they are hidden, because the walk must still enter them to find files.
 * @param {string} dir
 * @returns {Promise<Entry[]>}
 */
async function readEntries(dir) {
   /** @type {Entry[]} */
   const entries = [];
   try {
      for await (const dirent of await fsp.opendir(dir)) {
         if (SKIP_NAMES.has(dirent.name) || dirent.name.startsWith('.')) continue;
         entries.push({ name: dirent.name, isDir: dirent.isDirectory(), bytes: 0 });
      }
   } catch (error) {
      console.log('   (cannot read: ' + error.code + ')');
      return [];
   }

   entries.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));

   const files = entries.filter((entry) => !entry.isDir);
   await mapLimit(files, STAT_CONCURRENCY, async (entry) => {
      try {
         entry.bytes = (await fsp.stat(path.join(dir, entry.name))).size;
      } catch {
         entry.bytes = 0; // Gone or unreadable: show it, count nothing.
      }
   });

   return entries;
}

/* ---------- output ---------- */

/**
 * Build one printed line for an entry.
 * @param {Entry} entry
 * @param {string} fullPath
 * @param {Options} options
 * @returns {string}
 */
function describe(entry, fullPath, options) {
   let text = entry.name + (entry.isDir ? '/' : '');
   if (options.size && !entry.isDir) text += '  (' + formatBytes(entry.bytes) + ')';
   if (options.fullPath) {
      const relative = toPosix(path.relative(ROOT, fullPath)) || '.';
      text += '  ->  ' + relative;
   }
   return text;
}

/**
 * Gather one folder level, then print it and recurse.
 * @param {string} dir
 * @param {string} prefix
 * @param {number} levelsLeft
 * @param {Options} options
 * @param {Totals} totals
 * @returns {Promise<void>}
 */
async function walk(dir, prefix, levelsLeft, options, totals) {
   const entries = await readEntries(dir);

   for (let index = 0; index < entries.length; index++) {
      const entry = entries[index];
      const isLast = index === entries.length - 1;
      const fullPath = path.join(dir, entry.name);
      const branch = isLast ? '└── ' : '├── ';

      if (entry.isDir) {
         totals.dirs++;
         console.log(prefix + branch + describe(entry, fullPath, options));
         if (levelsLeft > 1) await walk(fullPath, prefix + (isLast ? '    ' : '│   '), levelsLeft - 1, options, totals);
      } else if (options.files) {
         totals.files++;
         totals.bytes += entry.bytes;
         console.log(prefix + branch + describe(entry, fullPath, options));
      }
   }
}

/**
 * Folders-only mode still needs a tree, files-only mode reads better flat.
 * @param {string} dir
 * @param {string} base    Folder that paths are relative to.
 * @param {number} levelsLeft
 * @param {Options} options
 * @param {Totals} totals
 * @returns {Promise<void>}
 */
async function walkFiles(dir, base, levelsLeft, options, totals) {
   const entries = await readEntries(dir);

   for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDir) {
         if (levelsLeft > 1) await walkFiles(fullPath, base, levelsLeft - 1, options, totals);
         continue;
      }
      totals.files++;
      totals.bytes += entry.bytes;
      const relative = toPosix(path.relative(base, fullPath));
      console.log('   ' + relative + (options.size ? '  (' + formatBytes(entry.bytes) + ')' : ''));
   }
}

/**
 * Print one folder report and add its counts to the running totals.
 * @param {string} dir
 * @param {string} title
 * @param {number} depth
 * @param {Options} options
 * @param {Totals} totals
 * @returns {Promise<void>}
 */
async function report(dir, title, depth, options, totals) {
   console.log('\n== ' + title + '/');
   const before = { ...totals };
   if (options.dirs) await walk(dir, '   ', depth, options, totals);
   else await walkFiles(dir, dir, depth, options, totals);

   const files = totals.files - before.files;
   const dirs = totals.dirs - before.dirs;
   const bytes = totals.bytes - before.bytes;
   if (!files && !dirs) {
      console.log('   (empty)');
      return;
   }
   console.log(
      '   -- ' + files + ' file(s), ' + dirs + ' folder(s)' + (options.size ? ', ' + formatBytes(bytes) : ''),
   );
}

/* ---------- main ---------- */

/**
 * Entry point.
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

   const picked = resolveTarget(options.target);
   if (options.target && !picked) {
      console.error('Not found: ' + options.target);
      return 1;
   }
   if (picked && !fs.statSync(picked).isDirectory()) {
      console.error('Not a folder: ' + options.target);
      return 1;
   }

   /** @type {Totals} */
   const totals = { files: 0, dirs: 0, bytes: 0 };
   const depth = options.depth;

   if (picked) {
      const title = toPosix(path.relative(ROOT, picked)) || '.';
      await report(picked, title, depth, options, totals);
   } else if (!options.target && process.argv.length <= 2) {
      await report(ROOT, 'root', ROOT_DEPTH, options, totals);
      for (const name of OVERVIEW_FOLDERS) {
         const dir = path.join(ROOT, name);
         if (fs.existsSync(dir)) await report(dir, name, OVERVIEW_DEPTH, options, totals);
      }
   } else {
      await report(ROOT, 'root', depth, options, totals);
   }

   console.log(
      '\nTotal: ' + totals.files + ' file(s), ' + totals.dirs + ' folder(s), ' + formatBytes(totals.bytes),
   );
   return 0;
}

main().then(
   (code) => process.exit(code),
   (error) => {
      console.error('Error: ' + (error && error.message ? error.message : error));
      process.exit(1);
   },
);
