import test from 'node:test';
import assert from 'node:assert/strict';

import cacheRegistry from '../../behavior_packs/uhcrun-b/scripts/shared/CacheRegistry.js';
import { captureConsole } from './support.js';

test('register ignores a cache without cleanup()', (t) => {
   const { warns } = captureConsole(t);
   const before = cacheRegistry.size;

   cacheRegistry.register('unit-no-cleanup', { delete() {} });

   assert.equal(cacheRegistry.size, before);
   assert.equal(warns.length, 1);
   assert.match(warns[0], /missing cleanup/);
});

test('register ignores null', (t) => {
   const { warns } = captureConsole(t);
   const before = cacheRegistry.size;

   cacheRegistry.register('unit-null', null);

   assert.equal(cacheRegistry.size, before);
   assert.equal(warns.length, 1);
});

test('cleanupAll calls cleanup(currentTick) on every cache', (t) => {
   captureConsole(t);
   const seen = [];

   cacheRegistry.register('unit-a', { cleanup: (tick) => seen.push('a' + tick) });
   cacheRegistry.register('unit-b', { cleanup: (tick) => seen.push('b' + tick) });

   cacheRegistry.cleanupAll(120);

   assert.deepEqual(seen, ['a120', 'b120']);
});

test('cleanupAll keeps running when one cache throws', (t) => {
   const { errors } = captureConsole(t);
   const seen = [];

   cacheRegistry.register('unit-broken', {
      cleanup: () => {
         throw new Error('cleanup died');
      },
   });
   cacheRegistry.register('unit-after', { cleanup: () => seen.push('after') });

   assert.doesNotThrow(() => cacheRegistry.cleanupAll(200));
   assert.equal(seen.includes('after'), true);
   assert.ok(errors.some((line) => line.includes('unit-broken')));
});

test('purgePlayer only touches caches that have delete()', (t) => {
   const { errors } = captureConsole(t);
   const deleted = [];

   cacheRegistry.register('unit-with-delete', {
      cleanup() {},
      delete: (id) => deleted.push(id),
   });
   cacheRegistry.register('unit-no-delete', { cleanup() {} });
   cacheRegistry.register('unit-delete-throws', {
      cleanup() {},
      delete: () => {
         throw new Error('delete died');
      },
   });

   assert.doesNotThrow(() => cacheRegistry.purgePlayer('player-9'));

   assert.deepEqual(deleted, ['player-9']);
   assert.ok(errors.some((line) => line.includes('unit-delete-throws')));
});
