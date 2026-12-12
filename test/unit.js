#!/usr/bin/env node
'use strict';

/**
 * @file Run the unit tests with the loader they need.
 *
 *   node test/unit.js                     run every *.test.js
 *   node test/unit.js events              run only files whose name matches
 *   node test/unit.js events --test-only  extra flags go to `node --test`
 *   node test/unit.js --help              this text
 *
 * The test files and the loader stay in ./unit/. The repo package.json says
 * `type: commonjs`, so the test files stay ES modules only through the resolve
 * hook in ./unit/register.js. This script adds `--import` for you, so you do
 * not have to type the long command.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const HERE = __dirname;
const TESTS = path.join(HERE, 'unit');
// `--import` needs a file URL on Windows: a bare `C:\...` path fails.
const REGISTER = pathToFileURL(path.join(TESTS, 'register.js')).href;

const HELP = [
   'Usage: node test/unit.js [name-filter ...] [node --test flags ...]',
   '',
   '  name-filter   run only test files whose name contains this text.',
   '                Several filters mean OR: a file runs when it matches',
   '                at least one of them.',
   '  --help        this text',
   '',
   'A filter goes before the first flag. To give a filter that starts with',
   '`-`, put `--` before it: `node test/unit.js -- -slow`.',
   '',
   'Any flag and its value are passed to `node --test`, for example:',
   '  node test/unit.js events --test-name-pattern "null"',
].join('\n');

/**
 * List the test files, name order, optionally filtered by name.
 * @param {string[]} filters
 * @returns {string[]} absolute paths
 */
function listTests(filters) {
   return fs
      .readdirSync(TESTS)
      .filter((name) => name.endsWith('.test.js'))
      .filter((name) => filters.length === 0 || filters.some((text) => name.toLowerCase().includes(text.toLowerCase())))
      .sort()
      .map((name) => path.join(TESTS, name));
}

/**
 * Split the args at the first flag: filters come first, flags are forwarded.
 * This keeps `--test-name-pattern null` from treating `null` as a file filter.
 * Everything after a `--` is a filter, so a filter may start with `-`.
 * @param {string[]} args
 * @returns {{ filters: string[], forward: string[] }}
 */
function splitArgs(args) {
   const separator = args.indexOf('--');
   const head = separator === -1 ? args : args.slice(0, separator);
   const tail = separator === -1 ? [] : args.slice(separator + 1);

   const firstFlag = head.findIndex((arg) => arg.startsWith('-'));
   if (firstFlag === -1) return { filters: [...head, ...tail], forward: [] };
   return { filters: [...head.slice(0, firstFlag), ...tail], forward: head.slice(firstFlag) };
}

/**
 * Entry point.
 * @returns {number} exit code of the test run
 */
function main() {
   const args = process.argv.slice(2);

   if (args.includes('--help')) {
      console.log(HELP);
      return 0;
   }

   if (!fs.existsSync(TESTS)) {
      console.error('Missing test folder: ' + TESTS);
      return 1;
   }

   const { filters, forward } = splitArgs(args);
   const files = listTests(filters);

   if (files.length === 0) {
      console.error('No test file matches: ' + filters.join(' '));
      return 1;
   }

   console.error('Running ' + files.length + ' test file(s)...');

   const result = spawnSync(process.execPath, ['--import', REGISTER, '--test', ...files, ...forward], {
      stdio: 'inherit',
   });

   if (result.error) {
      console.error('Failed to start ' + process.execPath + ': ' + result.error.message);
      return 1;
   }
   if (result.signal) {
      console.error('The test run stopped by signal ' + result.signal);
      return 1;
   }

   return result.status ?? 1;
}

process.exitCode = main();
