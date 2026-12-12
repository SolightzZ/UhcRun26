import test from 'node:test';
import assert from 'node:assert/strict';

import { ItemStack, system, __test } from './mock/minecraft-server.js';
import { makePlayer } from './support.js';

import { refreshPlayerCaches } from '../../behavior_packs/uhcrun-b/scripts/features/cache/CacheManager.js';
import { inventoryCache } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';
import { playerCache, playerTeamCache, uhcPlayerIds } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';
import { setGameRunningState } from '../../behavior_packs/uhcrun-b/scripts/features/match/State_Game.js';
import { notifyReviverCooldown } from '../../behavior_packs/uhcrun-b/scripts/features/revive/ReviveCooldown.js';
import { cancelReviveForPlayer, tryStartRevive } from '../../behavior_packs/uhcrun-b/scripts/features/revive/ReviveManager.js';
import ReviveSession from '../../behavior_packs/uhcrun-b/scripts/features/revive/ReviveSession.js';
import { getDeadPlayersInTeam, hasReviveItem, removeOneReviveItem, sendReviveTeamActionBar } from '../../behavior_packs/uhcrun-b/scripts/features/revive/ReviveUtil.js';
import { REVIVE_COOLDOWN_TICKS, REVIVE_DURATION_TICKS, REVIVE_ITEM_ID, clearAllReviveRuntime, reviverCooldown } from '../../behavior_packs/uhcrun-b/scripts/features/revive/State_Revive.js';
import { deathLocation, teamPlayerIndex } from '../../behavior_packs/uhcrun-b/scripts/features/team/State_Team.js';

function resetRevive() {
   clearAllReviveRuntime();
   deathLocation.clear();
   for (const set of teamPlayerIndex.values()) set.clear();
   playerCache.clear();
   playerTeamCache.clear();
   inventoryCache.clear();
   uhcPlayerIds.clear();
   setGameRunningState(false);
   __test.reset();
}

function withContainer(player, items) {
   const container = {
      size: items.length,
      getItem: (slot) => items[slot],
      setItem: (slot, item) => {
         items[slot] = item;
      },
      addItem: () => undefined,
   };
   player.getComponent = (id) => (id === 'minecraft:inventory' ? { container } : undefined);
   return container;
}

function makeSquad() {
   const dimension = { id: 'overworld' };
   const reviver = makePlayer({ id: 'rev-1', name: 'Alex', dimension, location: { x: 0, y: 64, z: 0 } });
   const target = makePlayer({ id: 'tgt-1', name: 'Steve', dimension, location: { x: 0, y: 64, z: 0 } });
   playerCache.set(reviver.id, reviver);
   playerCache.set(target.id, target);
   playerTeamCache.set(reviver.id, 'team1');
   playerTeamCache.set(target.id, 'team1');
   teamPlayerIndex.get('team1').add(reviver.id);
   uhcPlayerIds.add(reviver.id);
   deathLocation.set(target.id, { x: 0, y: 64, z: 0 });
   return { reviver, target, dimension };
}

test('revive items are found and consumed one at a time', (t) => {
   t.after(resetRevive);
   resetRevive();

   const player = makePlayer({ id: 'item-1' });
   const items = [undefined, new ItemStack(REVIVE_ITEM_ID, 2), new ItemStack(REVIVE_ITEM_ID, 0), new ItemStack('minecraft:stone', 1)];
   withContainer(player, items);

   assert.equal(hasReviveItem(player), true);
   assert.equal(removeOneReviveItem(player), true);
   assert.equal(items[1].amount, 1);

   assert.equal(removeOneReviveItem(player), true);
   assert.equal(items[1], undefined, 'the last head clears the slot');
   assert.equal(hasReviveItem(player), false);

   items[1] = new ItemStack('minecraft:stone', 1);
   assert.equal(hasReviveItem(makePlayer({ id: 'no-inv' })), false);
});

test('dead teammates are listed by name and get team action bars', (t) => {
   t.after(resetRevive);
   resetRevive();

   const { reviver, target } = makeSquad();
   const bars = [];
   reviver.onScreenDisplay.setActionBar = (text) => bars.push(text);

   const dead = [target, makePlayer({ id: 'tgt-2', name: 'Aaron' })];
   playerCache.set('tgt-2', dead[1]);
   playerTeamCache.set('tgt-2', 'team1');
   deathLocation.set('tgt-2', { x: 0, y: 64, z: 0 });

   assert.deepEqual(getDeadPlayersInTeam(reviver).map((p) => p.name), ['Aaron', 'Steve']);
   assert.deepEqual(getDeadPlayersInTeam(makePlayer({ id: 'loner' })), []);
   assert.deepEqual(getDeadPlayersInTeam(makePlayer({ id: 'bad', isValid: false })), []);

   sendReviveTeamActionBar('team1', 'Channeling...');
   __test.advanceTicks(2);
   assert.ok(bars.includes('Channeling...'));
});

test('revive cooldown blocks the reviver until it expires', (t) => {
   t.after(resetRevive);
   resetRevive();

   const reviver = makePlayer({ id: 'cd-1' });
   const messages = [];
   reviver.sendMessage = (text) => messages.push(text);

   assert.equal(notifyReviverCooldown(reviver), false, 'no cooldown yet');

   // 40 ticks left: the map stores when the revive happened, not when it ends.
   reviverCooldown.set(reviver.id, system.currentTick - (REVIVE_COOLDOWN_TICKS - 40));
   assert.equal(notifyReviverCooldown(reviver), true);
   assert.ok(messages[0].includes('2'), 'the message shows the remaining seconds');

   __test.advanceTicks(40);
   assert.equal(notifyReviverCooldown(reviver), false);
   assert.equal(reviverCooldown.has(reviver.id), false, 'an expired entry is removed');
});

test('revive session completes at the end of the channel', (t) => {
   t.after(resetRevive);
   resetRevive();

   const { reviver, target } = makeSquad();
   withContainer(reviver, [new ItemStack(REVIVE_ITEM_ID, 1)]);

   let completed = 0;
   const session = new ReviveSession(reviver, target, 'team1');
   session.onComplete(() => completed++);

   assert.equal(session.state, 'ACTIVE');
   assert.deepEqual(session.tick(), { ok: true });
   __test.advanceTicks(REVIVE_DURATION_TICKS);
   assert.deepEqual(session.tick(), { ok: true, finished: true });
   assert.equal(session.state, 'COMPLETED');
   assert.equal(completed, 1);
});

test('revive session cancels when the reviver moves too far or loses the item', (t) => {
   t.after(resetRevive);
   resetRevive();

   const { reviver, target } = makeSquad();
   const items = [new ItemStack(REVIVE_ITEM_ID, 1)];
   withContainer(reviver, items);

   const moved = new ReviveSession(reviver, target, 'team1');
   reviver.location = { x: 5, y: 64, z: 0 };
   const result = moved.tick();
   assert.equal(result.ok, false);
   assert.equal(result.sessionDone, true);
   assert.equal(moved.state, 'CANCELLED');

   reviver.location = { x: 0, y: 64, z: 0 };
   const noItem = new ReviveSession(reviver, target, 'team1');
   items[0] = undefined;
   assert.equal(noItem.tick().sessionDone, true);
   assert.equal(noItem.state, 'CANCELLED');

   items[0] = new ItemStack(REVIVE_ITEM_ID, 1);
   const otherTeam = new ReviveSession(reviver, target, 'team1');
   playerTeamCache.set(target.id, 'team2');
   assert.equal(otherTeam.tick().sessionDone, true);

   playerTeamCache.set(target.id, 'team1');
   const goneDeath = new ReviveSession(reviver, target, 'team1');
   deathLocation.delete(target.id);
   assert.equal(goneDeath.tick().sessionDone, true);
});

test('revive start checks phase, team and target death', (t) => {
   t.after(resetRevive);
   resetRevive();

   const { reviver, target } = makeSquad();
   const messages = [];
   reviver.sendMessage = (text) => messages.push(text);

   tryStartRevive(reviver, target);
   assert.equal(messages.length, 1, 'a revive needs a running game');

   setGameRunningState(true);
   uhcPlayerIds.delete(reviver.id);
   tryStartRevive(reviver, target);
   assert.ok(messages.length === 2, 'the reviver must be alive');

   uhcPlayerIds.add(reviver.id);
   deathLocation.delete(target.id);
   tryStartRevive(reviver, target);
   assert.equal(messages.length, 3, 'the target must be dead');

   deathLocation.set(target.id, { x: 0, y: 64, z: 0 });
   playerTeamCache.set(target.id, 'team2');
   tryStartRevive(reviver, target);
   assert.equal(messages.length, 4, 'only a teammate can be revived');

   cancelReviveForPlayer(reviver.id);
   assert.equal(reviverCooldown.has(reviver.id), false);
});

test('player cache refresh feeds the revive lookups and reset clears them', (t) => {
   t.after(resetRevive);
   resetRevive();

   const player = makePlayer({ id: 'spawn-1', name: 'Alex', hasTag: (tag) => tag === 'uhc' });
   playerTeamCache.set(player.id, 'team1');
   __test.worldPlayers.push(player);
   refreshPlayerCaches();

   assert.equal(playerCache.has('spawn-1'), true);
   assert.equal(uhcPlayerIds.has('spawn-1'), true);

   reviverCooldown.set('spawn-1', 500);
   clearAllReviveRuntime();
   assert.equal(reviverCooldown.size, 0);
});
