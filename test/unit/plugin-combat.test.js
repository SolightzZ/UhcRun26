import test from 'node:test';
import assert from 'node:assert/strict';

import { __test } from './mock/minecraft-server.js';
import { flushMicrotasks, makePlayer } from './support.js';

import anticheatCps from '../../behavior_packs/uhcrun-b/scripts/plugin/anticheat-cps/Controller.js';
import blockGuard from '../../behavior_packs/uhcrun-b/scripts/plugin/block-interact-guard/Controller.js';
import fishingHod from '../../behavior_packs/uhcrun-b/scripts/plugin/fishing-hod/Controller.js';
import knockback from '../../behavior_packs/uhcrun-b/scripts/plugin/knockback/Controller.js';
import plateKnockback from '../../behavior_packs/uhcrun-b/scripts/plugin/plate-knockback/Controller.js';
import projectileSounds from '../../behavior_packs/uhcrun-b/scripts/plugin/projectile-hit-sounds/Controller.js';
import { uhcPlayerIds } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';

const PLAYER = 'minecraft:player';

function fighter(id, overrides = {}) {
   return makePlayer({ id, name: id, typeId: PLAYER, ...overrides });
}

test('knockback pushes a player once per window', (t) => {
   const { errors } = (() => {
      const calls = [];
      return { errors: calls };
   })();
   const pushes = [];
   const victim = fighter('kb-victim', { applyKnockback: (dir, vertical) => pushes.push({ dir, vertical }) });
   const attacker = fighter('kb-attacker', { location: { x: 4, y: 64, z: 0 } });

   knockback.onEntityHurt({ hurtEntity: victim, damageSource: { damagingEntity: attacker } });
   assert.equal(pushes.length, 1);
   assert.equal(pushes[0].dir.x, -0.18, 'pushed away from the attacker');
   assert.equal(errors.length, 0);

   knockback.onEntityHurt({ hurtEntity: victim, damageSource: { damagingEntity: attacker } });
   assert.equal(pushes.length, 1, 'second hit inside the window is ignored');

   knockback.onEntityHurt({ hurtEntity: makePlayer({ id: 'mob' }), damageSource: { damagingEntity: attacker } });
   assert.equal(pushes.length, 1, 'non-player victims are ignored');

   knockback.onPlayerLeave({ playerId: 'kb-victim' });
});

test('knockback ignores a hit without a damaging player', () => {
   const victim = fighter('kb-2', { applyKnockback: () => assert.fail('should not push') });
   knockback.onEntityHurt({ hurtEntity: victim, damageSource: {} });
});

test('cps guard warns, then kicks, a player that clicks too fast', () => {
   const commands = [];
   const warnings = [];
   const attacker = fighter('cps-1', {
      dimension: { id: 'overworld', runCommand: (command) => commands.push(command) },
      onScreenDisplay: { setActionBar: (text) => warnings.push(text) },
   });
   __test.advanceTicks(20);

   for (let i = 0; i < 24; i++) {
      anticheatCps.onEntityHitEntity({ damagingEntity: attacker, hitEntity: fighter('cps-victim') });
   }

   __test.advanceTicks(1);
   assert.ok(commands.some((command) => command.startsWith('kick')));
   assert.ok(warnings.length >= 1);

   anticheatCps.onPlayerLeave({ playerId: 'cps-1' });
});

test('cps guard follows the admin tag on spawn', () => {
   const admin = fighter('cps-admin', { hasTag: (tag) => tag === 'admin' });

   anticheatCps.onPlayerSpawn({ player: admin });
   anticheatCps.onPlayerLeave({ playerId: 'cps-admin' });
});

test('fishing hook knocks the target and wears the rod', () => {
   const pushes = [];
   const target = fighter('fish-target', { applyKnockback: (dir, vertical) => pushes.push({ dir, vertical }) });
   const durability = { damage: 0, maxDurability: 64 };
   const rod = {
      typeId: 'minecraft:fishing_rod',
      getComponent: () => durability,
   };
   const written = [];
   const container = { getItem: () => rod, setItem: (slot, item) => written.push([slot, item]) };
   const source = fighter('fish-source', {
      getComponent: (id) => (id === 'minecraft:inventory' ? { container } : undefined),
   });

   const hook = { typeId: 'minecraft:fishing_hook', isValid: true, remove() {} };
   fishingHod.onProjectileHitEntity({
      projectile: hook,
      source,
      getEntityHit: () => ({ entity: target }),
   });

   assert.equal(pushes.length, 1);
   assert.equal(durability.damage, 2, 'rod wears by 2');
   assert.equal(written.length, 1);

   fishingHod.onProjectileHitEntity({
      projectile: hook,
      source,
      getEntityHit: () => ({ entity: source }),
   });
   assert.equal(pushes.length, 1, 'self hit is ignored');
});

test('projectile hit plays the hit sound and shows the distance', () => {
   const sounds = [];
   const bars = [];
   const shooter = fighter('proj-1', {
      playSound: (sound) => sounds.push(sound),
      onScreenDisplay: { setActionBar: (text) => bars.push(text) },
   });
   const target = fighter('proj-target', { location: { x: 10, y: 64, z: 0 } });

   projectileSounds.onProjectileHitEntity({
      projectile: { typeId: 'minecraft:arrow', isValid: true },
      source: shooter,
      getEntityHit: () => ({ entity: target }),
   });
   __test.advanceTicks(2);

   assert.deepEqual(sounds, ['random.orb']);
   assert.ok(bars.some((text) => text.includes('10.0m')));
});

test('projectile miss plays the low sound', () => {
   const sounds = [];
   const shooter = fighter('proj-2', { playSound: (sound) => sounds.push(sound) });

   projectileSounds.onProjectileHitEntity({
      projectile: { typeId: 'minecraft:arrow', isValid: true },
      source: shooter,
      getEntityHit: () => undefined,
   });
   __test.advanceTicks(2);

   assert.deepEqual(sounds, ['random.orb']);
});

test('pressure plate launches the player and plays a sound', () => {
   const pushes = [];
   const sounds = [];
   const dimension = {
      id: 'overworld',
      playSound: (sound) => sounds.push(sound),
   };
   const player = fighter('plate-1', { applyKnockback: (dir, vertical) => pushes.push({ dir, vertical }) });

   plateKnockback.onPressurePlatePush({
      block: { isValid: true, typeId: 'minecraft:stone_pressure_plate', dimension, location: { x: 0, y: 64, z: 0 } },
      source: player,
   });
   __test.advanceTicks(1);

   assert.equal(pushes.length, 1);
   assert.ok(pushes[0].vertical >= 1);
   assert.equal(sounds.length, 1);

   const before = pushes.length;
   plateKnockback.onPressurePlatePush({
      block: { isValid: true, typeId: 'minecraft:stone', dimension, location: { x: 0, y: 64, z: 0 } },
      source: player,
   });
   assert.equal(pushes.length, before, 'other blocks are ignored');
});

test('block guard cancels the denylist and spectator blocks', (t) => {
   t.after(() => {
      uhcPlayerIds.clear();
      __test.reset();
   });
   uhcPlayerIds.clear();

   const player = makePlayer({ id: 'guard-1' });
   const furnace = { isValid: true, typeId: 'minecraft:furnace' };
   const furnaceEvent = { block: furnace, player };
   blockGuard.onPlayerInteractWithBlock(furnaceEvent);
   assert.equal(furnaceEvent.cancel, true, 'furnace is on the denylist');

   const door = { isValid: true, typeId: 'minecraft:oak_trapdoor' };
   const doorEvent = { block: door, player };
   blockGuard.onPlayerInteractWithBlock(doorEvent);
   assert.equal(doorEvent.cancel, true, 'spectators cannot use doors');

   uhcPlayerIds.add('guard-1');
   const door2 = { isValid: true, typeId: 'minecraft:oak_trapdoor' };
   const door2Event = { block: door2, player };
   blockGuard.onPlayerInteractWithBlock(door2Event);
   assert.notEqual(door2Event.cancel, true, 'a uhc player can use a door');
});

test('block guard bounces a player off an ender chest', (t) => {
   t.after(() => __test.reset());
   const pushes = [];
   const player = makePlayer({
      id: 'guard-2',
      applyKnockback: (dir, vertical) => pushes.push({ dir, vertical }),
      getViewDirection: () => ({ x: 1, y: 0, z: 0 }),
   });
   const chest = { isValid: true, typeId: 'minecraft:ender_chest' };
   const chestEvent = { block: chest, player };

   blockGuard.onPlayerInteractWithBlock(chestEvent);
   __test.advanceTicks(2);

   assert.equal(chestEvent.cancel, true);
   assert.equal(pushes.length, 1);
});

test('block guard removes the illegal hopper minecart item', (t) => {
   t.after(() => __test.reset());
   const removed = [];
   const spawned = [];
   const entity = {
      typeId: 'minecraft:item',
      isValid: true,
      location: { x: 0, y: 64, z: 0 },
      dimension: { spawnParticle: (name) => spawned.push(name) },
      getComponent: () => ({ itemStack: { typeId: 'minecraft:hopper_minecart' } }),
      remove: () => removed.push(true),
   };

   blockGuard.onEntitySpawn({ entity });

   assert.deepEqual(removed, [true]);
   assert.equal(spawned.length, 1);

   const stone = {
      typeId: 'minecraft:item',
      isValid: true,
      dimension: { spawnParticle: () => assert.fail('no particle for stone') },
      getComponent: () => ({ itemStack: { typeId: 'minecraft:stone' } }),
      remove: () => assert.fail('stone must stay'),
   };
   blockGuard.onEntitySpawn({ entity: stone });
});
