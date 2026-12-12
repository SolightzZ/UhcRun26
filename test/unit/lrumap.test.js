import test from 'node:test';
import assert from 'node:assert/strict';

import { LRUMap } from '../../behavior_packs/uhcrun-b/scripts/shared/LRUMap.js';
import { __test } from './mock/minecraft-server.js';

test('LRUMap evicts the least recently used key at max size', () => {
   const map = new LRUMap(2);
   map.set('a', 1);
   map.set('b', 2);
   map.get('a'); // 'a' is now the newest
   map.set('c', 3);

   assert.equal(map.has('a'), true);
   assert.equal(map.has('b'), false);
   assert.equal(map.has('c'), true);
   assert.equal(map.size, 2);
});

test('LRUMap set of an existing key refreshes it and keeps the size', () => {
   const map = new LRUMap(2);
   map.set('a', 1);
   map.set('b', 2);
   map.set('a', 10);

   assert.equal(map.get('a'), 10);
   assert.equal(map.size, 2);
});

test('LRUMap without max size keeps every key', () => {
   const map = new LRUMap();
   for (let i = 0; i < 100; i++) map.set('k' + i, i);
   assert.equal(map.size, 100);
});

// TTL caches store the tick they were written at as the value, so `get()
// compares system.currentTick with the value.
test('LRUMap drops a cached tick after the TTL', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const map = new LRUMap(10, 5);
   map.set('a', 0);

   __test.advanceTicks(3);
   assert.equal(map.get('a'), 0);

   __test.advanceTicks(3);
   assert.equal(map.get('a'), undefined);
   assert.equal(map.size, 0);
});

test('LRUMap cleanup removes only expired numeric values', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const map = new LRUMap(10, 5);
   map.set('old', 0);
   __test.advanceTicks(10);
   map.set('fresh', 20);
   map.set('text', 'not a number');

   map.cleanup(12);

   assert.equal(map.has('old'), false);
   assert.equal(map.has('fresh'), true);
   assert.equal(map.has('text'), true);
});

test('LRUMap cleanup does nothing without a TTL', () => {
   const map = new LRUMap(10, 0);
   map.set('a', 1);
   map.cleanup(1000);
   assert.equal(map.has('a'), true);
});

test('LRUMap delete, has and clear', () => {
   const map = new LRUMap(5);
   map.set('a', 1);
   map.delete('a');
   assert.equal(map.has('a'), false);

   map.set('b', 2);
   map.clear();
   assert.equal(map.size, 0);
   assert.equal(map.get('b'), undefined);
});
