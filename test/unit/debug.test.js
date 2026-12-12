import test from 'node:test';
import assert from 'node:assert/strict';

import {
   createTestRunner,
   debugAssert,
   debugCount,
   debugCountReset,
   debugGroup,
   debugLog,
   debugTable,
   debugTime,
   debugTimeEnd,
   isDebugEnabled,
   setDebugEnabled,
} from '../../behavior_packs/uhcrun-b/scripts/shared/Debug.js';
import { captureConsole } from './support.js';

test('debug output is off by default and prints nothing', (t) => {
   t.after(() => setDebugEnabled(false));
   const { logs } = captureConsole(t);

   setDebugEnabled(false);
   assert.equal(isDebugEnabled(), false);

   debugLog('Unit', 'hidden');
   debugTable('Unit', [{ a: 1 }]);
   debugCount('hidden');
   debugTime('hidden');

   assert.equal(logs.length, 0);
   assert.equal(debugTimeEnd('Unit', 'hidden'), 0);
});

test('setDebugEnabled turns output on and warns once', (t) => {
   t.after(() => setDebugEnabled(false));
   const { logs } = captureConsole(t);

   setDebugEnabled(true);
   assert.equal(isDebugEnabled(), true);
   assert.equal(logs.length, 1);
   assert.match(logs[0], /debug output is ON/);

   debugLog('Unit', 'visible', 42);
   assert.match(logs[1], /^\[Unit\] visible 42$/);
});

test('debugLog drops the tag when it is empty', (t) => {
   t.after(() => setDebugEnabled(false));
   const { logs } = captureConsole(t);
   setDebugEnabled(true);
   logs.length = 0;

   debugLog('', 'tagless');
   assert.match(logs[0], /^\[Debug\] tagless$/);
});

test('debugTable prints plain lines for an empty table', (t) => {
   t.after(() => setDebugEnabled(false));
   const { logs } = captureConsole(t);
   setDebugEnabled(true);
   logs.length = 0;

   debugTable('Unit', []);
   assert.match(logs[0], /table has no rows/);
});

test('debugGroup always runs the body, even when disabled', (t) => {
   t.after(() => setDebugEnabled(false));
   captureConsole(t);

   setDebugEnabled(false);
   let ran = 0;
   debugGroup('Unit', 'label', () => ran++);
   assert.equal(ran, 1);

   setDebugEnabled(true);
   debugGroup('Unit', 'label', () => ran++);
   assert.equal(ran, 2);
});

test('debugAssert reports and never throws', (t) => {
   t.after(() => setDebugEnabled(false));
   captureConsole(t);

   setDebugEnabled(false);
   assert.equal(debugAssert(false, 'off'), false);
   assert.equal(debugAssert(true, 'on'), true);

   setDebugEnabled(true);
   assert.doesNotThrow(() => debugAssert(false, 'on'));
   assert.equal(debugAssert(true, 'on'), true);
});

test('debugCount counts per label and resets', (t) => {
   t.after(() => {
      setDebugEnabled(false);
      debugCountReset();
   });
   captureConsole(t);
   setDebugEnabled(true);
   debugCountReset();

   assert.equal(debugCount('a'), 1);
   assert.equal(debugCount('a'), 2);
   assert.equal(debugCount('b'), 1);

   debugCountReset('a');
   assert.equal(debugCount('a'), 1);
   assert.equal(debugCount('b'), 2);
});

test('debugTimeEnd reports elapsed time for a started timer', (t) => {
   t.after(() => setDebugEnabled(false));
   const { logs } = captureConsole(t);
   setDebugEnabled(true);
   logs.length = 0;

   debugTime('unit-timer');
   const elapsed = debugTimeEnd('Unit', 'unit-timer');

   assert.equal(typeof elapsed, 'number');
   assert.ok(elapsed >= 0);
   assert.match(logs[0], /unit-timer \d+ms/);
});

test('createTestRunner counts passes and failures', (t) => {
   const { logs, errors } = captureConsole(t);

   const runner = createTestRunner('UnitRunner');
   runner.test('passes', () => {});
   runner.test('fails', () => {
      throw new Error('bad');
   });
   runner.test('passes after a failure', () => {});

   const result = runner.done();

   assert.equal(result.passed, 2);
   assert.equal(result.failed, 1);
   assert.equal(result.total, 3);
   assert.equal(runner.results.length, 3);
   assert.equal(errors.length, 1);
   assert.ok(logs.some((line) => line.includes('2 passed, 1 failed')));
});

test('createTestRunner rejects a non-function body', (t) => {
   captureConsole(t);

   const runner = createTestRunner();
   runner.test('bad body', 'not a function');
   const result = runner.done();

   assert.equal(result.failed, 1);
   assert.equal(result.passed, 0);
});
