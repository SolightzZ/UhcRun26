import test from 'node:test';
import assert from 'node:assert/strict';

import {
   deathBatchRunning,
   deathQueue,
   enqueueDeath,
   itemVacuumQueue,
   itemVacuumRunning,
   setDeathBatchRunning,
   setItemVacuumRunning,
} from '../../behavior_packs/uhcrun-b/scripts/shared/State_Queue.js';

test('enqueueDeath ignores empty entries', (t) => {
   t.after(() => deathQueue.length = 0);
   deathQueue.length = 0;

   enqueueDeath(null);
   enqueueDeath(undefined);
   assert.equal(deathQueue.length, 0);

   enqueueDeath({ id: 'p1' });
   assert.deepEqual(deathQueue, [{ id: 'p1' }]);
});

test('enqueueDeath stops at 64 entries', (t) => {
   t.after(() => deathQueue.length = 0);
   deathQueue.length = 0;

   for (let i = 0; i < 70; i++) enqueueDeath({ id: 'p' + i });

   assert.equal(deathQueue.length, 64);
   assert.equal(deathQueue[63].id, 'p63');
});

test('running flags follow their setters', () => {
   setItemVacuumRunning(true);
   assert.equal(itemVacuumRunning, true);
   setItemVacuumRunning(false);
   assert.equal(itemVacuumRunning, false);

   setDeathBatchRunning(true);
   assert.equal(deathBatchRunning, true);
   setDeathBatchRunning(false);
   assert.equal(deathBatchRunning, false);
});

test('the item vacuum queue is exported and mutable by its owner', (t) => {
   t.after(() => itemVacuumQueue.clear());
   itemVacuumQueue.clear();

   assert.equal(typeof itemVacuumQueue.shift, 'function');
   itemVacuumQueue.push({ x: 1 });
   assert.equal(itemVacuumQueue.length, 1);
   assert.deepEqual(itemVacuumQueue.shift(), { x: 1 });
   assert.equal(itemVacuumQueue.length, 0);
});
