import test from 'node:test';
import assert from 'node:assert/strict';

import blockFillerUtil from '../../behavior_packs/uhcrun-b/scripts/features/block-filler/BlockFillerUtil.js';

test('calculateBounds orders the corners and clamps Y to the world height', () => {
   const bounds = blockFillerUtil.calculateBounds(10, 100, 10, -10, 500, -10);

   assert.deepEqual(bounds, { minX: -10, maxX: 10, minY: 100, maxY: 319, minZ: -10, maxZ: 10 });

   const low = blockFillerUtil.calculateBounds(0, -200, 0, 0, 5, 0);
   assert.equal(low.minY, -64);
   assert.equal(low.maxY, 5);
});

test('calculateBounds rejects coordinates outside the world limit', () => {
   assert.equal(blockFillerUtil.calculateBounds(0, 0, 0, 30000001, 1, 1), null);
   assert.equal(blockFillerUtil.calculateBounds(-30000001, 0, 0, 0, 1, 1), null);
});

test('calculateBlockCount multiplies the three sizes', () => {
   assert.equal(blockFillerUtil.calculateBlockCount({ minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1 }), 8);
   assert.equal(blockFillerUtil.calculateBlockCount({ minX: 0, maxX: 9, minY: 0, maxY: 0, minZ: 0, maxZ: 0 }), 10);
});

test('splitBounds cuts along X when X is the largest axis', () => {
   const stack = [];
   blockFillerUtil.splitBounds({ minX: 0, maxX: 9, minY: 0, maxY: 0, minZ: 0, maxZ: 0 }, stack);

   assert.equal(stack.length, 2);
   assert.deepEqual([stack[0].minX, stack[0].maxX], [0, 4]);
   assert.deepEqual([stack[1].minX, stack[1].maxX], [5, 9]);
});

test('splitBounds cuts along Z when Z is the largest axis', () => {
   const stack = [];
   blockFillerUtil.splitBounds({ minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 9 }, stack);

   assert.deepEqual([stack[0].minZ, stack[0].maxZ], [0, 4]);
   assert.deepEqual([stack[1].minZ, stack[1].maxZ], [5, 9]);
});

test('splitBounds cuts along Y and pushes the lower half first', () => {
   const upward = [];
   blockFillerUtil.splitBounds({ minX: 0, maxX: 0, minY: 0, maxY: 9, minZ: 0, maxZ: 0 }, upward);
   assert.deepEqual([upward[0].minY, upward[0].maxY], [5, 9]);
   assert.deepEqual([upward[1].minY, upward[1].maxY], [0, 4]);

   const downward = [];
   blockFillerUtil.splitBounds(
      { minX: 0, maxX: 0, minY: 0, maxY: 9, minZ: 0, maxZ: 0 },
      downward,
      blockFillerUtil.DOWNWARD_Y,
   );
   assert.deepEqual([downward[0].minY, downward[0].maxY], [0, 4]);
   assert.deepEqual([downward[1].minY, downward[1].maxY], [5, 9]);
});

test('fastRandomInt stays below the given maximum', () => {
   for (let i = 0; i < 500; i++) {
      const value = blockFillerUtil.fastRandomInt(5);
      assert.ok(Number.isInteger(value));
      assert.ok(value >= 0 && value < 5);
   }
});

test('randomBlock never picks the same entry twice in a row', () => {
   blockFillerUtil.CATEGORY_MAP.set('unit-mode', ['a', 'b', 'c']);
   blockFillerUtil.resetUtilState();

   let previous = null;
   for (let i = 0; i < 50; i++) {
      const value = blockFillerUtil.randomBlock('unit-mode');
      assert.notEqual(value, previous);
      previous = value;
   }
});

test('randomBlock falls back to AIR for an unknown mode', () => {
   blockFillerUtil.AIR = 'air';
   assert.equal(blockFillerUtil.randomBlock('no-such-mode'), 'air');
});

test('createBlockResolver returns a fixed block when blockId is set', () => {
   const resolver = blockFillerUtil.createBlockResolver('anything', { blockId: 'minecraft:stone' });
   assert.equal(resolver().type.id, 'minecraft:stone');
   assert.equal(resolver(), resolver());
});

test('resolveBlock caches permutations and evicts the oldest', () => {
   blockFillerUtil.PERM_CACHE.clear();

   const first = blockFillerUtil.resolveBlock('minecraft:dirt');
   assert.equal(blockFillerUtil.resolveBlock('minecraft:dirt'), first);
   assert.equal(blockFillerUtil.PERM_CACHE.size, 1);

   for (let i = 0; i < blockFillerUtil.MAX_CACHE_SIZE + 5; i++) {
      blockFillerUtil.resolveBlock('minecraft:test_' + i);
   }

   assert.equal(blockFillerUtil.PERM_CACHE.size, blockFillerUtil.MAX_CACHE_SIZE);
   assert.equal(blockFillerUtil.PERM_CACHE.has('minecraft:dirt'), false);
});
