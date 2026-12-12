import test from 'node:test';
import assert from 'node:assert/strict';

import {
   inventoryCache,
   isUHC,
   playerCache,
   purgeOrphanInventoryCache,
   uhcPlayerIds,
} from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';

function resetCaches() {
   inventoryCache.clear();
   playerCache.clear();
   uhcPlayerIds.clear();
}

test('purgeOrphanInventoryCache removes entries without a player', (t) => {
   t.after(resetCaches);
   resetCaches();

   playerCache.set('online', { id: 'online' });
   inventoryCache.set('online', { slots: 1 });
   inventoryCache.set('offline', { slots: 2 });

   const purged = purgeOrphanInventoryCache();

   assert.equal(purged, 1);
   assert.equal(inventoryCache.has('online'), true);
   assert.equal(inventoryCache.has('offline'), false);
});

test('purgeOrphanInventoryCache returns 0 when nothing is orphaned', (t) => {
   t.after(resetCaches);
   resetCaches();

   playerCache.set('a', { id: 'a' });
   inventoryCache.set('a', {});

   assert.equal(purgeOrphanInventoryCache(), 0);
   assert.equal(inventoryCache.size, 1);
});

test('isUHC follows the uhc player id set', (t) => {
   t.after(resetCaches);
   resetCaches();

   // The helper returns the operand itself for a missing entity, so test truthiness.
   assert.ok(!isUHC(null));
   assert.ok(!isUHC(undefined));
   assert.equal(isUHC({ id: 'p1' }), false);

   uhcPlayerIds.add('p1');
   assert.equal(isUHC({ id: 'p1' }), true);
   assert.equal(isUHC({ id: 'p2' }), false);
});
