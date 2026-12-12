import test from 'node:test';
import assert from 'node:assert/strict';

import { go, setNav } from '../../behavior_packs/uhcrun-b/scripts/shared/MenuRouter.js';
import { captureConsole, flushMicrotasks, makePlayer } from './support.js';

test('setNav then go calls the handler with the player and extra args', (t) => {
   captureConsole(t);
   const calls = [];

   setNav('unit:echo', (player, a, b) => calls.push([player, a, b]));
   const player = makePlayer();
   go(player, 'unit:echo', 'x', 2);

   assert.equal(calls.length, 1);
   assert.equal(calls[0][0], player);
   assert.equal(calls[0][1], 'x');
   assert.equal(calls[0][2], 2);
});

test('go logs an error for an unregistered name and does not throw', (t) => {
   const { errors } = captureConsole(t);

   assert.doesNotThrow(() => go(makePlayer(), 'unit:missing'));

   assert.equal(errors.length, 1);
   assert.match(errors[0], /not registered/);
});

test('setNav rejects values that are not functions', (t) => {
   const { errors } = captureConsole(t);

   setNav('unit:bad', 'not a handler');
   assert.equal(errors.length, 1);

   go(makePlayer(), 'unit:bad');
   assert.equal(errors.length, 2);
});

test('go catches a handler that throws', (t) => {
   const { errors } = captureConsole(t);

   setNav('unit:throws', () => {
      throw new Error('form failed');
   });

   assert.doesNotThrow(() => go(makePlayer(), 'unit:throws'));
   assert.equal(errors.length, 1);
   assert.match(errors[0], /failed/);
});

test('go attaches a rejection handler to an async handler', async (t) => {
   const { errors } = captureConsole(t);

   setNav('unit:asyncBad', async () => {
      throw new Error('async form failed');
   });

   go(makePlayer(), 'unit:asyncBad');
   await flushMicrotasks();

   assert.equal(errors.length, 1);
   assert.match(errors[0], /async failed/);
});

test('go passes a resolved async handler without logging', async (t) => {
   const { errors } = captureConsole(t);
   let resolved = false;

   setNav('unit:asyncOk', async () => {
      resolved = true;
   });

   go(makePlayer(), 'unit:asyncOk');
   await flushMicrotasks();

   assert.equal(resolved, true);
   assert.equal(errors.length, 0);
});
