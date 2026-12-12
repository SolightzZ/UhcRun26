import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

// test/unit.js is the runner, so these cases start it as a child. The filters
// name small test files only: the child must never start this file again.

const HERE = import.meta.dirname;
const RUNNER = path.join(HERE, '..', 'unit.js');

function run(args) {
   return spawnSync(process.execPath, [RUNNER, ...args], { encoding: 'utf8' });
}

test('--help prints the usage and exits 0', () => {
   const result = run(['--help']);

   assert.equal(result.status, 0);
   assert.match(result.stdout, /^Usage: node test\/unit\.js/);
   assert.match(result.stdout, /Several filters mean OR/);
   assert.equal(result.stderr, '', 'help does not start a test run');
});

test('a filter with no match exits 1 and says so', () => {
   const result = run(['no-test-file-has-this-name']);

   assert.equal(result.status, 1);
   assert.match(result.stderr, /No test file matches: no-test-file-has-this-name/);
   assert.equal(result.stdout, '', 'no test was started');
});

test('a matching filter runs one test file and exits 0', () => {
   const result = run(['lrumap']);

   assert.equal(result.status, 0, result.stderr);
   assert.match(result.stderr, /Running 1 test file\(s\)/);
});

test('two filters mean OR: both matching files run', () => {
   const result = run(['lrumap', 'opqueue']);

   assert.equal(result.status, 0, result.stderr);
   assert.match(result.stderr, /Running 2 test file\(s\)/);
});

test('a filter after -- is not read as a flag', () => {
   const result = run(['--', '-not-a-flag-filter']);

   assert.equal(result.status, 1);
   assert.match(result.stderr, /No test file matches: -not-a-flag-filter/);
});
