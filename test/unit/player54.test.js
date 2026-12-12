import test from 'node:test';
import assert from 'node:assert/strict';

import { __test } from './mock/minecraft-server.js';
import {
   enqueuePlayerMessage,
   enqueuePlayerSetActionBar,
} from '../../behavior_packs/uhcrun-b/scripts/shared/MessageBatcher.js';
import { batchPlayers } from '../../behavior_packs/uhcrun-b/scripts/shared/BatchPlayers.js';
import { makePlayer } from './support.js';

const MAX_PLAYERS = 54;

function makePlayers(count, overrides = {}) {
   const players = [];
   for (let i = 0; i < count; i++) players.push(makePlayer({ id: 'p' + i, name: 'P' + i, ...overrides }));
   return players;
}

function makeDisplayPlayers(count) {
   const players = [];
   const displays = [];
   for (let i = 0; i < count; i++) {
      const display = { messages: [], bars: [] };
      players.push(
         makePlayer({
            id: 'p' + i,
            name: 'P' + i,
            sendMessage: (message) => display.messages.push(message),
            onScreenDisplay: {
               setTitle: () => {},
               setActionBar: (text) => display.bars.push(text),
            },
         }),
      );
      displays.push(display);
   }
   return { players, displays };
}

test('54 players: batched setup finishes in 18 ticks with 3 players per tick', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const players = makePlayers(MAX_PLAYERS);
   const perTick = [];
   let done = 0;

   batchPlayers(
      players,
      () => {
         perTick[perTick.length - 1]++;
      },
      {
         batchSize: 3,
         intervalTicks: 1,
         onDone: () => {
            done = 1;
         },
      },
   );

   for (let tick = 0; tick < 18; tick++) {
      perTick.push(0);
      __test.advanceTicks(1);
   }

   assert.equal(perTick.length, 18);
   assert.deepEqual(perTick, new Array(18).fill(3), 'each tick runs 3 players');
   assert.equal(done, 1);
   assert.equal(__test.pendingTimers, 0);
});

test('54 players: the 6-per-tick batch finishes in 9 ticks', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const players = makePlayers(MAX_PLAYERS);
   let done = 0;

   batchPlayers(players, () => {}, { batchSize: 6, intervalTicks: 1, onDone: () => done++ });

   __test.advanceTicks(8);
   assert.equal(done, 0, 'still running after 8 ticks');
   __test.advanceTicks(1);
   assert.equal(done, 1, 'finished after 9 ticks');
   assert.equal(__test.pendingTimers, 0);
});

// Wall clock in this mock is not the real server MSPT, so the time check below
// only catches a gross regression. The delivery checks (every player gets every
// text, bounded tick count) are the real assertions and do not depend on the
// machine speed.
const TICK_BUDGET_MS = 100;

test('1 to 54 players: per-tick work stays under the MSPT budget', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const rows = [];

   for (let count = 1; count <= MAX_PLAYERS; count++) {
      __test.reset();
      const { players, displays } = makeDisplayPlayers(count);
      const texts = [];

      // Fixed load per player count: 10 chat lines + 10 action bars.
      for (let i = 0; i < 10; i++) {
         const text = 'n' + count + '-msg-' + i;
         texts.push(text);
         enqueuePlayerMessage(players, text);
         enqueuePlayerSetActionBar(players, text);
      }

      let ticks = 0;
      let maxTick = 0;
      while (__test.pendingTimers > 0 && ticks < 20) {
         const started = performance.now();
         __test.advanceTicks(1);
         const elapsed = performance.now() - started;
         if (elapsed > maxTick) maxTick = elapsed;
         ticks++;
      }

      rows.push({ count, ticks, maxTick });

      assert.ok(ticks < 20, count + ' players: the queues did not drain in 19 ticks (ran ' + ticks + ')');
      assert.ok(
         maxTick < TICK_BUDGET_MS,
         count + ' players: one tick took ' + maxTick.toFixed(2) + ' ms (gross-regression budget ' + TICK_BUDGET_MS + ' ms)',
      );
      for (let p = 0; p < count; p++) {
         assert.deepEqual(displays[p].messages, texts, count + ' players: messages for player ' + p);
         assert.deepEqual(displays[p].bars, texts, count + ' players: action bars for player ' + p);
      }
   }

   const worst = rows.reduce((a, b) => (b.maxTick > a.maxTick ? b : a));
   t.diagnostic(
      'sweep 1..54: worst tick ' +
         worst.maxTick.toFixed(2) +
         ' ms at ' +
         worst.count +
         ' players; last row ' +
         JSON.stringify(rows[rows.length - 1]) +
         '; rows ' +
         rows.map((r) => r.count + ':' + r.ticks + 't/' + r.maxTick.toFixed(2) + 'ms').join(' '),
   );
});

test('54 players: one message pass drains in 3 ticks', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const { players, displays } = makeDisplayPlayers(MAX_PLAYERS);
   const texts = [];

   const started = Date.now();
   for (let i = 0; i < 20; i++) {
      const text = 'tick load ' + i;
      texts.push(text);
      enqueuePlayerMessage(players, text);
      enqueuePlayerSetActionBar(players, text);
   }
   __test.advanceTicks(3);
   const elapsed = Date.now() - started;
   t.diagnostic('54-player message pass: ' + elapsed.toFixed(2) + ' ms');

   for (let p = 0; p < displays.length; p++) {
      assert.deepEqual(displays[p].messages, texts, 'messages for player ' + p);
      assert.deepEqual(displays[p].bars, texts, 'action bars for player ' + p);
   }
});
