import test from 'node:test';
import assert from 'node:assert/strict';

import {
   UhcError,
   assert as assertThrows,
   describeError,
   handleAsync,
   isUhcError,
   logError,
   logWarn,
   propagate,
   safeTask,
   toError,
   tryAsync,
   tryCatch,
} from '../../behavior_packs/uhcrun-b/scripts/shared/ErrorHandler.js';
import { captureConsole, flushMicrotasks } from './support.js';

test('toError keeps Error objects and wraps other values', () => {
   const original = new Error('boom');
   assert.equal(toError(original), original);

   const wrapped = toError('text value');
   assert.ok(wrapped instanceof UhcError);
   assert.equal(wrapped.code, 'NON_ERROR_THROWN');
   assert.equal(wrapped.message, 'text value');
});

test('describeError adds the UhcError code only', () => {
   assert.equal(describeError(new UhcError('boom', 'E_BOOM')), 'boom (E_BOOM)');
   assert.equal(describeError(new Error('plain')), 'plain');
});

test('assert throws UhcError with the given code', () => {
   assert.doesNotThrow(() => assertThrows(true, 'never'));

   assert.throws(
      () => assertThrows(false, 'must fail', 'CUSTOM_CODE'),
      (error) => error instanceof UhcError && error.code === 'CUSTOM_CODE' && error.message === 'must fail',
   );
});

test('isUhcError and UhcError shape', () => {
   const error = new UhcError('msg', 'CODE', 'cause-value');
   assert.ok(isUhcError(error));
   assert.ok(error instanceof Error);
   assert.equal(error.name, 'UhcError');
   assert.equal(error.cause, 'cause-value');
   assert.equal(isUhcError(new Error('x')), false);
});

test('tryCatch returns the value, the fallback, and always runs onFinally', (t) => {
   captureConsole(t);
   let finallyCalls = 0;
   const onFinally = () => {
      finallyCalls++;
   };

   assert.equal(tryCatch('T', () => 7, { onFinally }), 7);
   assert.equal(tryCatch('T', () => { throw new Error('bad'); }, { fallback: 'fb', onFinally }), 'fb');
   assert.equal(finallyCalls, 2);
});

test('tryCatch rejects a non-function argument', (t) => {
   captureConsole(t);
   assert.throws(() => tryCatch('T', null), (error) => error.code === 'INVALID_ARGUMENT');
});

test('propagate logs then rethrows the same error', (t) => {
   const { errors } = captureConsole(t);
   const boom = new Error('boom');

   assert.equal(propagate('T', () => 1), 1);
   assert.throws(() => propagate('T', () => { throw boom; }), (error) => error === boom);
   assert.equal(errors.length, 1);
});

test('safeTask passes arguments, returns the result and swallows errors', async (t) => {
   const { errors } = captureConsole(t);

   const ok = safeTask('T', function (a, b) {
      return a + b;
   });
   assert.equal(ok(2, 3), 5);

   const failing = safeTask('T', () => {
      throw new Error('task died');
   });
   assert.equal(failing(), undefined);
   assert.equal(errors.length, 1);

   const rejecting = safeTask('T', () => Promise.reject(new Error('async died')));
   rejecting();
   await flushMicrotasks();
   assert.equal(errors.length, 2);
});

test('safeTask keeps `this` and rejects a non-function', (t) => {
   captureConsole(t);
   const holder = { value: 42, read: safeTask('T', function () { return this.value; }) };
   assert.equal(holder.read(), 42);
   assert.throws(() => safeTask('T', 'not a function'), (error) => error.code === 'INVALID_ARGUMENT');
});

test('tryAsync returns value and fallback', async (t) => {
   captureConsole(t);
   assert.equal(await tryAsync('T', async () => 'ok'), 'ok');
   assert.equal(await tryAsync('T', async () => { throw new Error('bad'); }, { fallback: [] }).then((v) => JSON.stringify(v)), '[]');
});

test('handleAsync returns the same promise and passes non-promises through', async (t) => {
   const { errors } = captureConsole(t);

   const promise = Promise.reject(new Error('rejected'));
   assert.equal(handleAsync(promise, 'T'), promise);
   await flushMicrotasks();
   assert.equal(errors.length, 1);

   assert.equal(handleAsync('plain', 'T'), 'plain');
   assert.equal(handleAsync(undefined, 'T'), undefined);
});

test('logError and logWarn never throw, even for odd values', (t) => {
   const { errors, warns } = captureConsole(t);

   assert.doesNotThrow(() => logError('T', 'with error', new Error('e')));
   assert.doesNotThrow(() => logError('T', 'without error', undefined));
   assert.doesNotThrow(() => logError('', 'bad tag', { not: 'an error' }));
   assert.doesNotThrow(() => logWarn('T', 'a warning'));
   assert.equal(errors.length, 3);
   assert.equal(warns.length, 1);
});
