import test from 'node:test';
import assert from 'node:assert/strict';

import { __test, world } from './mock/minecraft-server.js';
import { makePlayer, resetAddonState } from './support.js';
import {
   enqueueBroadcast,
   enqueuePlayerMessage,
} from '../../behavior_packs/uhcrun-b/scripts/shared/MessageBatcher.js';
import { enqueueAddEffect } from '../../behavior_packs/uhcrun-b/scripts/shared/AddEffectBatcher.js';
import { playerTeamCache } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';
import { ctx } from '../../behavior_packs/uhcrun-b/scripts/features/border/BorderState.js';

// The mock and the test helpers are what every other test trusts, so their
// guards get their own checks.

test('world.gameRules rejects a name that is not a GameRules property', () => {
   assert.throws(() => {
      world.gameRules.locatorBar = 'off';
   }, /Unknown GameRules property "locatorBar"/);
   assert.throws(() => world.gameRules.locatorBar, /Unknown GameRules property "locatorBar"/);

   world.gameRules.pvp = true;
   assert.equal(world.gameRules.pvp, true);
   __test.reset();
   assert.equal(world.gameRules.pvp, false);

   world.gameRules.showTags = true;
   __test.reset();
   assert.equal(world.gameRules.showTags, undefined, 'reset drops a rule that a test set');
});

test('makePlayer gives each player a different id', () => {
   const first = makePlayer();
   const second = makePlayer();

   assert.notEqual(first.id, second.id);
   assert.equal(makePlayer({ id: 'fixed-id' }).id, 'fixed-id', 'an explicit id wins');
});

test('resetAddonState drops queued work and addon state', async (t) => {
   t.after(() => __test.reset());

   const player = makePlayer();
   enqueuePlayerMessage(player, 'left over');
   enqueueBroadcast('left over');
   enqueueAddEffect(player, 'minecraft:speed', 100);
   playerTeamCache.set(player.id, 'team1');
   ctx.targetRadius = 80;

   assert.ok(__test.pendingTimers > 0, 'the batchers scheduled a flush');

   await resetAddonState();

   assert.equal(__test.pendingTimers, 0, 'the queued flushes are cancelled');
   assert.equal(playerTeamCache.size, 0);
   assert.equal(ctx.targetRadius, null);

   // The text was queued before the reset; it must not be dropped as a duplicate.
   const delivered = [];
   const fresh = makePlayer({ id: 'fresh-player', sendMessage: (text) => delivered.push(text) });
   enqueuePlayerMessage(fresh, 'left over');
   __test.advanceTicks(1);
   assert.deepEqual(delivered, ['left over']);
});
