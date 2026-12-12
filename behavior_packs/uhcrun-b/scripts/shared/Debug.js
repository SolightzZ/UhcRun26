// Debug.js — debugging tools for UHCRun scripts.
//
// One switch turns all output on or off. Default is OFF, so no debug noise
// reaches a live world.
//
//   import { setDebugEnabled, debugLog, debugTable, debugTime, debugTimeEnd } from '../shared/Debug.js';
//
//   setDebugEnabled(true);
//   debugLog('Match', 'players', world.getAllPlayers().length);
//   debugTable('Teams', rows);
//   debugTime('spread');
//   ...work...
//   debugTimeEnd('spread');
//
// Tools: log, info, warn, error, table, group, count, time, trace, assert.
// Every tool has a fallback. If the engine console lacks table/group/count/time,
// the module prints plain lines instead and never throws.
//
// Unit testing helper:
//   const runner = createTestRunner('Util');
//   runner.test('adds 1 + 2', () => assert(sum(1, 2) === 3, 'sum failed'));
//   runner.done();

import { system } from '@minecraft/server';
import { logError, logWarn, UhcError } from './ErrorHandler.js';

const DEFAULT_TAG = 'Debug';
const MAX_LINE = 1000;

let enabled = false;

/** Turn debug output on or off for the whole add-on. */
export function setDebugEnabled(value) {
   enabled = value === true;
   if (enabled) debugLog('Debug', 'debug output is ON');
}

export function isDebugEnabled() {
   return enabled;
}

function tagOf(tag) {
   return typeof tag === 'string' && tag.length > 0 ? tag : DEFAULT_TAG;
}

function safeText(value) {
   if (typeof value === 'string') return value;
   if (value instanceof Error) return value.message;
   try {
      const json = JSON.stringify(value);
      return json === undefined ? String(value) : json;
   } catch {
      try {
         return String(value);
      } catch {
         return '<unprintable value>';
      }
   }
}

function line(tag, args) {
   let text = `[${tagOf(tag)}]`;
   for (let i = 0; i < args.length; i++) {
      text += ' ' + safeText(args[i]);
   }
   return text.length > MAX_LINE ? text.slice(0, MAX_LINE) + '…' : text;
}

function hasMethod(name) {
   try {
      return typeof console?.[name] === 'function';
   } catch {
      return false;
   }
}

function emit(method, fallbackMethod, text) {
   try {
      const fn = hasMethod(method) ? console[method] : console?.[fallbackMethod];
      if (typeof fn === 'function') fn.call(console, text);
   } catch {
      // Debug output must never throw.
   }
}

/** Log values. Example: debugLog('Match', 'players', count). */
export function debugLog(tag, ...args) {
   if (!enabled) return;
   emit('log', 'log', line(tag, args));
}

/** Log an informational line. */
export function debugInfo(tag, ...args) {
   if (!enabled) return;
   emit('info', 'log', line(tag, args));
}

/** Log a warning line. Warnings also pass through ErrorHandler.logWarn. */
export function debugWarn(tag, message) {
   if (!enabled) return;
   logWarn(tagOf(tag), safeText(message));
}

/** Log an error line with stack. Errors also pass through ErrorHandler.logError. */
export function debugError(tag, message, error) {
   if (!enabled) return;
   logError(tagOf(tag), safeText(message), error);
}

/** Print an array of objects as a table, or as plain lines when table is missing. */
export function debugTable(tag, rows) {
   if (!enabled) return;
   if (!Array.isArray(rows) || rows.length === 0) {
      debugLog(tag, 'table has no rows');
      return;
   }
   try {
      if (hasMethod('table')) {
         console.table(rows);
         return;
      }
   } catch {}
   for (let i = 0; i < rows.length; i++) {
      debugLog(tag, '#' + i, rows[i]);
   }
}

/** Open a console group, run fn, then close the group even if fn throws. */
export function debugGroup(tag, label, fn) {
   if (!enabled) {
      if (typeof fn === 'function') fn();
      return;
   }
   const useGroup = hasMethod('group') && hasMethod('groupEnd');
   try {
      if (useGroup) console.group(`[${tagOf(tag)}] ${safeText(label)}`);
      else debugLog(tag, label);
      if (typeof fn === 'function') fn();
   } catch (error) {
      debugError(tag, 'group body failed', error);
   } finally {
      if (useGroup) {
         try {
            console.groupEnd();
         } catch {}
      }
   }
}

const counters = new Map();

/** Count calls with the same label. */
export function debugCount(label) {
   if (!enabled) return 0;
   const key = safeText(label ?? 'default');
   const next = (counters.get(key) ?? 0) + 1;
   counters.set(key, next);
   if (hasMethod('count')) {
      try {
         console.count(key);
         return next;
      } catch {}
   }
   emit('log', 'log', `${key}: ${next}`);
   return next;
}

/** Reset one counter, or all counters when no label is given. */
export function debugCountReset(label) {
   if (label === undefined) counters.clear();
   else counters.delete(safeText(label));
}

const timers = new Map();

/** Start a timer. Uses Date.now() so it works without console.time. */
export function debugTime(label) {
   if (!enabled) return;
   timers.set(safeText(label ?? 'default'), Date.now());
}

/** Stop a timer and log the elapsed milliseconds. Returns the elapsed time. */
export function debugTimeEnd(tag, label) {
   if (!enabled) return 0;
   const key = safeText(label ?? 'default');
   const started = timers.get(key);
   timers.delete(key);
   if (started === undefined) {
      debugLog(tag, key, 'timer was not started');
      return 0;
   }
   const elapsed = Date.now() - started;
   debugLog(tag, key, elapsed + 'ms');
   return elapsed;
}

// Tick-work warnings are NOT gated by the debug switch: a slow system is a real
// problem. The line prints only when the system passes the limit, so a healthy
// tick stays silent.
export const SLOW_TICK_MS = 8;
// A system that is slow every tick would print every tick, so each tag prints
// at most once per this many ticks. A chronic problem still shows up.
const SLOW_TICK_GAP = 20;
const _lastSlowTick = new Map();

export function warnSlowTick(tag, elapsedMs) {
   if (!(elapsedMs >= SLOW_TICK_MS)) return;
   const key = tagOf(tag);

   let tick = 0;
   try {
      tick = system.currentTick;
   } catch {}

   const last = _lastSlowTick.get(key);
   if (last !== undefined && tick - last < SLOW_TICK_GAP) return;
   _lastSlowTick.set(key, tick);

   emit('warn', 'log', `[Slow] ${key}: ${elapsedMs.toFixed(1)} ms`);
}

/** Print a stack trace with a tag. */
export function debugTrace(tag, message = '') {
   if (!enabled) return;
   const text = line(tag, [message]);
   try {
      if (hasMethod('trace')) {
         console.trace(text);
         return;
      }
   } catch {}
   debugLog(tag, message + '\n' + safeText(new Error().stack ?? ''));
}

/**
 * Log a message when the condition is false. Never throws.
 * Use assert() from ErrorHandler when the code must stop.
 */
export function debugAssert(condition, message, tag = 'Assert') {
   if (condition) return true;
   if (enabled) {
      emit('error', 'log', line(tag, ['assert failed:', message]));
   }
   return false;
}

/**
 * Small unit test runner. Each test is isolated: one failure does not stop
 * the next test.
 *   const runner = createTestRunner('Util');
 *   runner.test('name', () => { ... });
 *   runner.done();
 */
export function createTestRunner(tag = 'Test') {
   const results = [];

   function test(name, fn) {
      try {
         if (typeof fn !== 'function') throw new UhcError('test body must be a function', 'INVALID_ARGUMENT');
         fn();
         results.push({ name, ok: true });
      } catch (error) {
         results.push({ name, ok: false, error });
      }
   }

   function done() {
      let passed = 0;
      for (let i = 0; i < results.length; i++) {
         const result = results[i];
         if (result.ok) {
            passed++;
            emit('log', 'log', `[${tagOf(tag)}] PASS ${result.name}`);
         } else {
            logError(tagOf(tag), `FAIL ${result.name}`, result.error);
         }
      }
      const failed = results.length - passed;
      emit('log', 'log', `[${tagOf(tag)}] ${passed} passed, ${failed} failed`);
      return { passed, failed, total: results.length };
   }

   return { test, done, results };
}
