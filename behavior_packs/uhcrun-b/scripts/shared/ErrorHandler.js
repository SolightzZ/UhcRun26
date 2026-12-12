// ErrorHandler.js — error handling helpers for UHCRun.
//
// No imports, no global state, no setup. Import a function and call it.
//
//   import { safeTask, tryCatch, assert, UhcError } from '../shared/ErrorHandler.js';
//
//   system.run(safeTask('MyPlugin', () => doWork()));
//   const value = tryCatch('MyPlugin', () => readThing(), { fallback: 0 });
//   assert(player?.isValid, 'Player is not valid', 'PLAYER_INVALID');
//   handleAsync(somePromise, 'MyPlugin');
//   await tryAsync('MyPlugin', async () => loadData(), { fallback: [] });
//
// Pattern map:
//   try...catch .... tryCatch()
//   finally ......... tryCatch / tryAsync option `onFinally`
//   throw ........... assert() / throw new UhcError()
//   custom type ..... UhcError with `.code` and `.cause`
//   propagation ..... propagate() / rethrow()
//   async ........... handleAsync() / tryAsync()
//
// Rules kept in this file:
//   - a logger never throws and never prints more than MAX_LOG_LENGTH chars
//   - a wrapped task never stops the engine loop
//   - a bad argument fails early with a clear UhcError

const DEFAULT_TAG = 'ErrorHandler';
const MAX_LOG_LENGTH = 2000;

/**
 * Custom error type. `code` is a short label for log searches.
 * `cause` keeps the original error or value.
 */
export class UhcError extends Error {
   constructor(message, code = 'UHC_ERROR', cause = undefined) {
      super(message);
      this.name = 'UhcError';
      this.code = code;
      this.cause = cause;
   }
}

/** True when the value is a UhcError. */
export function isUhcError(error) {
   return error instanceof UhcError;
}

function safeString(value) {
   try {
      return String(value);
   } catch {
      return '<unprintable value>';
   }
}

function normalizeTag(tag) {
   return typeof tag === 'string' && tag.length > 0 ? tag : DEFAULT_TAG;
}

function truncate(text) {
   return text.length > MAX_LOG_LENGTH ? text.slice(0, MAX_LOG_LENGTH) + '…' : text;
}

function requireFunction(value, name) {
   if (typeof value !== 'function') {
      throw new UhcError(`${name} must be a function, got ${typeof value}`, 'INVALID_ARGUMENT');
   }
   return value;
}

/** Turn any thrown value into an Error object. Never throws. */
export function toError(value) {
   if (value instanceof Error) return value;
   return new UhcError(safeString(value), 'NON_ERROR_THROWN', value);
}

/** One line for logs: error message plus the UhcError code. Never throws. */
export function describeError(error) {
   const err = toError(error);
   const code = isUhcError(err) && err.code ? ` (${err.code})` : '';
   return safeString(err.message) + code;
}

/** Log an error. This function never throws and never floods the log. */
export function logError(tag, message, error) {
   try {
      const err = error instanceof Error ? error : null;
      const text = err ? `${safeString(err.message)}\n${safeString(err.stack ?? '')}` : safeString(error);
      console.error(`[${normalizeTag(tag)}] ${safeString(message)}:`, truncate(text));
   } catch {
      // Logging must never throw.
   }
}

/** Log a warning. This function never throws. */
export function logWarn(tag, message) {
   try {
      console.warn(`[${normalizeTag(tag)}] ${safeString(message)}`);
   } catch {}
}

/** Throw a UhcError when the condition is false. */
export function assert(condition, message, code = 'UHC_ASSERT') {
   if (!condition) throw new UhcError(message, code);
}

/** Re-throw an error unchanged. Use in a catch block to keep propagation clear. */
export function rethrow(error) {
   throw error;
}

function runFinally(tag, onFinally) {
   if (typeof onFinally !== 'function') return;
   try {
      onFinally();
   } catch (error) {
      logError(tag, 'finally block failed', error);
   }
}

/**
 * Run `fn` inside try/catch/finally.
 * options: { fallback, onFinally }
 * Returns the result of `fn`, or `fallback` when `fn` throws.
 * A promise returned by `fn` is not awaited; its rejection is logged.
 */
export function tryCatch(tag, fn, options = undefined) {
   requireFunction(fn, 'fn');
   const fallback = options?.fallback;
   try {
      const result = fn();
      handleAsync(result, tag);
      return result;
   } catch (error) {
      logError(tag, 'caught error', error);
      return fallback;
   } finally {
      runFinally(tag, options?.onFinally);
   }
}

/**
 * Run `fn`. Log the error, then throw it again (error propagation).
 * Returns the result of `fn` when it succeeds.
 */
export function propagate(tag, fn, message = 'error, rethrowing') {
   requireFunction(fn, 'fn');
   try {
      return fn();
   } catch (error) {
      logError(tag, message, error);
      throw error;
   }
}

/**
 * Attach a rejection handler to a promise. Returns the same promise.
 * Values that are not promises pass through unchanged.
 */
export function handleAsync(promise, tag, message = 'async task rejected') {
   if (!promise || typeof promise.then !== 'function') return promise;
   try {
      promise.then(undefined, (error) => logError(tag, message, error));
   } catch (error) {
      logError(tag, 'failed to attach async handler', error);
   }
   return promise;
}

/**
 * Await `task()` inside try/catch/finally.
 * options: { fallback, onFinally }
 * Returns the awaited value, or `fallback` when the task throws or rejects.
 */
export async function tryAsync(tag, task, options = undefined) {
   requireFunction(task, 'task');
   const fallback = options?.fallback;
   try {
      return await task();
   } catch (error) {
      logError(tag, 'async task failed', error);
      return fallback;
   } finally {
      runFinally(tag, options?.onFinally);
   }
}

/**
 * Wrap a callback for system.run / system.runInterval / system.runTimeout.
 * Sync errors and promise rejections are logged; the engine keeps running.
 * Arguments are passed through and the result is returned when it succeeds.
 */
export function safeTask(tag, fn) {
   requireFunction(fn, 'fn');
   return function (...args) {
      try {
         const result = fn.apply(this, args);
         handleAsync(result, tag, 'async task rejected');
         return result;
      } catch (error) {
         logError(tag, 'task failed', error);
         return undefined;
      }
   };
}
