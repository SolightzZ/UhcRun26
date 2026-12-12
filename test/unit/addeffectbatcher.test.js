import test from 'node:test';
import assert from 'node:assert/strict';

import { __test } from './mock/minecraft-server.js';
import {
   enqueueAddEffect,
   enqueueAddEffectToPlayers,
   enqueueRemoveEffect,
} from '../../behavior_packs/uhcrun-b/scripts/shared/AddEffectBatcher.js';
import { captureConsole, makePlayer } from './support.js';

function makeEffectPlayer() {
   const calls = { added: [], removed: [] };
   const player = makePlayer({
      addEffect: (type, duration, options) => calls.added.push({ type, duration, options }),
      removeEffect: (type) => calls.removed.push(type),
   });
   return { player, calls };
}

test('enqueueAddEffect applies the effect on the next tick', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const { player, calls } = makeEffectPlayer();
   enqueueAddEffect(player, 'regeneration', 200, { amplifier: 2 });

   assert.equal(calls.added.length, 0);
   __test.advanceTicks(1);

   assert.deepEqual(calls.added, [{ type: 'regeneration', duration: 200, options: { amplifier: 2 } }]);
});

test('enqueueAddEffect rejects bad input', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const { player, calls } = makeEffectPlayer();

   enqueueAddEffect(null, 'regeneration', 200);
   enqueueAddEffect(makePlayer({ isValid: false }), 'regeneration', 200);
   enqueueAddEffect(player, '', 200);
   enqueueAddEffect(player, 42, 200);
   enqueueAddEffect(player, 'regeneration', 0);
   enqueueAddEffect(player, 'regeneration', -5);
   enqueueAddEffect(player, 'regeneration', 'soon');
   __test.advanceTicks(2);

   assert.equal(calls.added.length, 0);
});

test('enqueueAddEffectToPlayers queues one effect per valid player', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const a = makeEffectPlayer();
   const b = makeEffectPlayer();
   enqueueAddEffectToPlayers([a.player, makePlayer({ id: 'gone', isValid: false }), b.player], 'resistance', 100);
   __test.advanceTicks(1);

   assert.equal(a.calls.added.length, 1);
   assert.equal(b.calls.added.length, 1);
   assert.equal(b.calls.added[0].type, 'resistance');
});

test('enqueueRemoveEffect removes on the next tick', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const { player, calls } = makeEffectPlayer();
   enqueueRemoveEffect(player, 'invisibility');
   __test.advanceTicks(1);

   assert.deepEqual(calls.removed, ['invisibility']);
});

test('enqueueRemoveEffect rejects a missing effect type', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const { player, calls } = makeEffectPlayer();
   enqueueRemoveEffect(player, undefined);
   enqueueRemoveEffect(null, 'invisibility');
   __test.advanceTicks(1);

   assert.equal(calls.removed.length, 0);
});

test('a player that throws does not stop the batch', (t) => {
   t.after(() => __test.reset());
   __test.reset();
   const { errors } = captureConsole(t);

   const broken = makePlayer({
      id: 'broken',
      addEffect: () => {
         throw new Error('effect failed');
      },
   });
   const ok = makeEffectPlayer();

   enqueueAddEffect(broken, 'speed', 100);
   enqueueAddEffect(ok.player, 'speed', 100);
   __test.advanceTicks(1);

   assert.equal(ok.calls.added.length, 1);
   assert.equal(errors.length, 1);
});

test('effects queued beyond the batch size run on later ticks', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const player = makeEffectPlayer();
   for (let i = 0; i < 12; i++) enqueueAddEffect(player.player, 'speed', 100);

   __test.advanceTicks(1);
   assert.equal(player.calls.added.length, 10);

   __test.advanceTicks(1);
   assert.equal(player.calls.added.length, 12);
});
