import test from 'node:test';
import assert from 'node:assert/strict';

import { batchPlayers } from '../../behavior_packs/uhcrun-b/scripts/shared/BatchPlayers.js';
import { __test } from './mock/minecraft-server.js';
import { captureConsole, makePlayer } from './support.js';

function makePlayers(count) {
   const players = [];
   for (let i = 0; i < count; i++) players.push(makePlayer({ id: 'p' + i, name: 'P' + i }));
   return players;
}

test('batchPlayers spreads the list over several ticks', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const players = makePlayers(5);
   const done = [];
   const finished = [];

   batchPlayers(players, (player) => done.push(player.id), { batchSize: 2, intervalTicks: 1, onDone: () => finished.push(true) });

   assert.deepEqual(done, []);
   __test.advanceTicks(1);
   assert.deepEqual(done, ['p0', 'p1']);
   __test.advanceTicks(1);
   assert.deepEqual(done, ['p0', 'p1', 'p2', 'p3']);
   __test.advanceTicks(1);
   assert.deepEqual(done, ['p0', 'p1', 'p2', 'p3', 'p4']);
   assert.equal(finished.length, 1);
   assert.equal(__test.pendingTimers, 0);
});

test('batchPlayers skips players that are no longer valid', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const players = [makePlayer({ id: 'ok1' }), makePlayer({ id: 'gone', isValid: false }), makePlayer({ id: 'ok2' })];
   const done = [];

   batchPlayers(players, (player) => done.push(player.id), { batchSize: 3 });
   __test.advanceTicks(1);

   assert.deepEqual(done, ['ok1', 'ok2']);
});

test('batchPlayers keeps going when one step throws', (t) => {
   t.after(() => __test.reset());
   __test.reset();
   const { errors } = captureConsole(t);

   const players = makePlayers(3);
   const done = [];

   batchPlayers(
      players,
      (player) => {
         if (player.id === 'p1') throw new Error('step failed');
         done.push(player.id);
      },
      { batchSize: 3 },
   );
   __test.advanceTicks(1);

   assert.deepEqual(done, ['p0', 'p2']);
   assert.equal(errors.length, 1);
});

test('batchPlayers calls onDone at once for an empty list', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   let calls = 0;
   batchPlayers([], () => {}, { onDone: () => calls++ });

   assert.equal(calls, 1);
   assert.equal(__test.pendingTimers, 0);
});

test('batchPlayers treats a zero batch size as one player per tick', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const players = makePlayers(2);
   const done = [];

   batchPlayers(players, (player) => done.push(player.id), { batchSize: 0 });
   __test.advanceTicks(1);
   assert.deepEqual(done, ['p0']);
   __test.advanceTicks(1);
   assert.deepEqual(done, ['p0', 'p1']);
   assert.equal(__test.pendingTimers, 0);
});

test('batchPlayers waits the requested interval between batches', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const players = makePlayers(3);
   const done = [];

   batchPlayers(players, (player) => done.push(player.id), { batchSize: 1, intervalTicks: 2 });
   __test.advanceTicks(1);
   assert.deepEqual(done, []);
   __test.advanceTicks(1);
   assert.deepEqual(done, ['p0']);
   __test.advanceTicks(2);
   assert.deepEqual(done, ['p0', 'p1']);
});

test('batchPlayers handles a null list as empty', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   let calls = 0;
   assert.doesNotThrow(() => batchPlayers(null, () => {}, { onDone: () => calls++ }));
   assert.equal(calls, 1);
});
