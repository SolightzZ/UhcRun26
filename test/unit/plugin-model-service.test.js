import test from 'node:test';
import assert from 'node:assert/strict';

import { ItemStack, __test, system } from './mock/minecraft-server.js';
import { captureConsole, makePlayer } from './support.js';

import anticheatModel from '../../behavior_packs/uhcrun-b/scripts/plugin/anticheat-cps/Model.js';
import anticheatService from '../../behavior_packs/uhcrun-b/scripts/plugin/anticheat-cps/Service.js';
import autoSmeltController from '../../behavior_packs/uhcrun-b/scripts/plugin/auto-smelt/Controller.js';
import autoSmeltModel from '../../behavior_packs/uhcrun-b/scripts/plugin/auto-smelt/Model.js';
import blockGuardModel from '../../behavior_packs/uhcrun-b/scripts/plugin/block-interact-guard/Model.js';
import blockGuardService from '../../behavior_packs/uhcrun-b/scripts/plugin/block-interact-guard/Service.js';
import enchantModel from '../../behavior_packs/uhcrun-b/scripts/plugin/enchant/Model.js';
import enchantService from '../../behavior_packs/uhcrun-b/scripts/plugin/enchant/Service.js';
import fishingModel from '../../behavior_packs/uhcrun-b/scripts/plugin/fishing-hod/Model.js';
import fishingService from '../../behavior_packs/uhcrun-b/scripts/plugin/fishing-hod/Service.js';
import consumeModel from '../../behavior_packs/uhcrun-b/scripts/plugin/item-consume-effects/Model.js';
import consumeService from '../../behavior_packs/uhcrun-b/scripts/plugin/item-consume-effects/Service.js';
import pickupModel from '../../behavior_packs/uhcrun-b/scripts/plugin/item-pickup/Model.js';
import pickupService from '../../behavior_packs/uhcrun-b/scripts/plugin/item-pickup/Service.js';
import knockbackModel from '../../behavior_packs/uhcrun-b/scripts/plugin/knockback/Model.js';
import knockbackService from '../../behavior_packs/uhcrun-b/scripts/plugin/knockback/Service.js';
import plateModel from '../../behavior_packs/uhcrun-b/scripts/plugin/plate-knockback/Model.js';
import projectileModel from '../../behavior_packs/uhcrun-b/scripts/plugin/projectile-hit-sounds/Model.js';
import projectileService from '../../behavior_packs/uhcrun-b/scripts/plugin/projectile-hit-sounds/Service.js';
import tntModel from '../../behavior_packs/uhcrun-b/scripts/plugin/tnt-instant/Model.js';
import tntService from '../../behavior_packs/uhcrun-b/scripts/plugin/tnt-instant/Service.js';
import { inventoryCache } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';

const PLAYER = 'minecraft:player';

function fighter(id, overrides = {}) {
   return makePlayer({ id, name: id, typeId: PLAYER, ...overrides });
}

// --- anticheat-cps -------------------------------------------------------

test('anticheat model keeps the cps limits and the sample buffer shape', () => {
   assert.equal(anticheatModel.MAX_CPS, 18);
   assert.equal(anticheatModel.HARD_LIMIT, 24);
   assert.equal(anticheatModel.WINDOW_TICKS, 20);
   assert.equal(anticheatModel.BUF_SIZE, 24);

   const data = anticheatModel.createPlayerData();
   assert.ok(data.buf instanceof Uint8Array);
   assert.equal(data.buf.length, 24);
   assert.equal(data.head, 0);
   assert.equal(data.count, 0);
   assert.equal(data.BUF_SIZE, 24);
});

test('anticheat player state cleanup drops stale players only', (t) => {
   t.after(() => anticheatModel.playerState.clear());
   anticheatModel.playerState.clear();

   anticheatModel.playerState.set('stale', { lastWarnTick: 0, count: 0, head: 0, buf: [], BUF_SIZE: 24 });
   anticheatModel.playerState.set('recent', { lastWarnTick: 450, count: 0, head: 0, buf: [], BUF_SIZE: 24 });
   anticheatModel.playerState.set('ring', { lastWarnTick: 0, count: 1, head: 1, buf: [0], BUF_SIZE: 24 });

   anticheatModel.playerState.cleanup(500);

   assert.equal(anticheatModel.playerState.has('stale'), false, 'old idle entry is removed');
   assert.equal(anticheatModel.playerState.has('recent'), true, 'recent entry stays');
   assert.equal(anticheatModel.playerState.has('ring'), false, 'old buffered hit is removed');
});

test('anticheat counts hits inside the window and stops at a stale one', () => {
   const data = { buf: new Uint8Array(24), head: 2, count: 2, BUF_SIZE: 24 };
   data.buf[0] = 70;
   data.buf[1] = 95;

   assert.equal(anticheatService.countRecentHits(data, 100), 1, 'counts newest, stops at the old tick');

   const fresh = { buf: new Uint8Array(24), head: 2, count: 2, BUF_SIZE: 24 };
   fresh.buf[0] = 85;
   fresh.buf[1] = 95;

   assert.equal(anticheatService.countRecentHits(fresh, 100), 2);
   assert.equal(anticheatService.countRecentHits({ buf: new Uint8Array(24), head: 0, count: 0, BUF_SIZE: 24 }, 100), 0);
});

test('anticheat warning reaches the action bar and a sound', (t) => {
   captureConsole(t);
   const bars = [];
   const sounds = [];
   const player = fighter('ac-warn', {
      onScreenDisplay: { setActionBar: (text) => bars.push(text) },
      playSound: (sound) => sounds.push(sound),
   });

   anticheatService.warnPlayer(player, 19);
   __test.advanceTicks(1);

   assert.ok(bars.some((text) => text.includes('19 CPS')));
   assert.deepEqual(sounds, ['note.bass']);

   anticheatService.warnPlayer(makePlayer({ isValid: false }), 19);
   __test.advanceTicks(1);
   assert.equal(bars.length, 1, 'invalid player gets nothing');
});

test('anticheat kick runs the kick command', (t) => {
   captureConsole(t);
   const commands = [];
   const player = fighter('ac-kick', {
      dimension: { id: 'overworld', runCommand: (command) => commands.push(command) },
   });

   anticheatService.kickPlayer(player, 30);
   __test.advanceTicks(1);

   assert.equal(commands.length, 1);
   assert.ok(commands[0].startsWith('kick "ac-kick"'));
});

test('anticheat alert goes to the admins that are online', (t) => {
   t.after(() => anticheatModel.adminPlayers.clear());
   captureConsole(t);
   anticheatModel.adminPlayers.clear();

   const messages = [];
   const sounds = [];
   const admin = fighter('ac-admin', {
      sendMessage: (text) => messages.push(text),
      playSound: (sound) => sounds.push(sound),
   });
   anticheatModel.adminPlayers.set(admin.id, admin);

   anticheatService.alertAdmins(fighter('ac-cheater'), 21);
   __test.advanceTicks(2);

   assert.equal(messages.length, 1);
   assert.ok(messages[0].includes('ac-cheater'));
   assert.deepEqual(sounds, ['random.screenshot']);
});

// --- auto-smelt controller ----------------------------------------------

test('auto-smelt controller queues a job for an ore and a matching tool', (t) => {
   t.after(() => {
      inventoryCache.clear();
      autoSmeltModel.pendingJobs.clear();
      autoSmeltModel.scheduledCells.clear();
      autoSmeltModel.toolCache.clear();
   });
   captureConsole(t);
   inventoryCache.clear();
   autoSmeltModel.pendingJobs.clear();
   autoSmeltModel.scheduledCells.clear();
   autoSmeltModel.toolCache.clear();

   const container = { getItem: () => ({ typeId: 'minecraft:iron_pickaxe' }) };
   const player = fighter('as-1', { getComponent: (id) => (id === 'minecraft:inventory' ? { container } : undefined) });
   const dimension = { id: 'overworld', getEntities: () => [] };
   const event = {
      player,
      brokenBlockPermutation: { type: { id: 'minecraft:iron_ore' } },
      block: { location: { x: 0, y: 64, z: 0 }, dimension },
   };

   autoSmeltController.onPlayerBreakBlock(event);

   assert.equal(autoSmeltModel.pendingJobs.get('overworld:0:0').length, 1);
   assert.equal(autoSmeltModel.scheduledCells.has('overworld:0:0'), true);

   __test.advanceTicks(2);
   assert.equal(autoSmeltModel.pendingJobs.has('overworld:0:0'), false, 'batch flushed');
});

test('auto-smelt batches ore breaks per 16-block cell, not per dimension', (t) => {
   t.after(() => {
      inventoryCache.clear();
      autoSmeltModel.pendingJobs.clear();
      autoSmeltModel.scheduledCells.clear();
      autoSmeltModel.toolCache.clear();
   });
   captureConsole(t);
   inventoryCache.clear();
   autoSmeltModel.pendingJobs.clear();
   autoSmeltModel.scheduledCells.clear();
   autoSmeltModel.toolCache.clear();

   const container = { getItem: () => ({ typeId: 'minecraft:iron_pickaxe' }) };
   const player = fighter('as-3', { getComponent: (id) => (id === 'minecraft:inventory' ? { container } : undefined) });
   const dimension = { id: 'overworld', getEntities: () => [] };
   const breakAt = (x, z) =>
      autoSmeltController.onPlayerBreakBlock({
         player,
         brokenBlockPermutation: { type: { id: 'minecraft:iron_ore' } },
         block: { location: { x, y: 64, z }, dimension },
      });

   breakAt(0, 0);
   breakAt(4, 4);
   breakAt(400, 0);

   assert.equal(autoSmeltModel.pendingJobs.get('overworld:0:0').length, 2, 'same cell shares one batch');
   assert.equal(autoSmeltModel.pendingJobs.get('overworld:25:0').length, 1, 'a far player gets its own batch');

   __test.advanceTicks(2);
   assert.equal(autoSmeltModel.pendingJobs.size, 0, 'both batches flushed');
});

test('auto-smelt controller ignores a missing player, block and tool', (t) => {
   t.after(() => {
      inventoryCache.clear();
      autoSmeltModel.toolCache.clear();
   });
   captureConsole(t);
   inventoryCache.clear();

   assert.doesNotThrow(() => autoSmeltController.onPlayerBreakBlock({ player: undefined, brokenBlockPermutation: { type: { id: 'minecraft:iron_ore' } } }));

   const player = fighter('as-2');
   autoSmeltController.onPlayerBreakBlock({
      player,
      brokenBlockPermutation: { type: { id: 'minecraft:stone' } },
   });

   const container = { getItem: () => ({ typeId: 'minecraft:iron_shovel' }) };
   player.getComponent = (id) => (id === 'minecraft:inventory' ? { container } : undefined);
   autoSmeltController.onPlayerBreakBlock({
      player,
      brokenBlockPermutation: { type: { id: 'minecraft:iron_ore' } },
      block: { location: { x: 0, y: 64, z: 0 }, dimension: { id: 'overworld' } },
   });

   assert.equal(autoSmeltModel.pendingJobs.size, 0, 'a shovel does not smelt an ore');
});

// --- block-interact-guard -----------------------------------------------

test('block guard model lists the denied blocks and door keywords', () => {
   assert.equal(blockGuardModel.BLOCK_DENYLIST.has('minecraft:furnace'), true);
   assert.equal(blockGuardModel.BLOCK_DENYLIST.has('minecraft:stone'), false);
   assert.equal(blockGuardModel.SPECTATOR_DENYLIST.has('minecraft:chest'), true);
   assert.equal(blockGuardModel.DOOR_REGEX.test('minecraft:oak_trapdoor'), true);
   assert.equal(blockGuardModel.DOOR_REGEX.test('minecraft:oak_planks'), false);
   assert.equal(blockGuardModel.soundCycle.next(), 'mob.shulker.shoot');
});

test('block guard service caches the door check', () => {
   blockGuardModel.doorLikeCache.clear();

   assert.equal(blockGuardService.isDoorLike('minecraft:oak_trapdoor'), true);
   assert.equal(blockGuardModel.doorLikeCache.get('minecraft:oak_trapdoor'), true);
   assert.equal(blockGuardService.isDoorLike('minecraft:stone'), false);
   assert.equal(blockGuardModel.doorLikeCache.get('minecraft:stone'), false);
});

test('block guard bounces off an ender chest after a tick', (t) => {
   captureConsole(t);
   const pushes = [];
   const sounds = [];
   const player = fighter('bg-1', {
      getViewDirection: () => ({ x: 1, y: 0, z: 0 }),
      applyKnockback: (dir, vertical) => pushes.push({ dir, vertical }),
      playSound: (sound) => sounds.push(sound),
   });
   const event = { block: { typeId: 'minecraft:ender_chest' }, player };

   blockGuardService.handleEnderChest(event, player);
   assert.equal(event.cancel, true);

   __test.advanceTicks(2);
   assert.equal(pushes.length, 1);
   assert.deepEqual(pushes[0].dir, { x: -2, z: -0 });
   assert.equal(sounds.length, 1);

   const invalidEvent = { block: { typeId: 'minecraft:ender_chest' }, player: makePlayer({ isValid: false }) };
   blockGuardService.handleEnderChest(invalidEvent, invalidEvent.player);
   assert.equal(invalidEvent.cancel, true, 'cancel happens even for an invalid player');
});

// --- enchant ------------------------------------------------------------

test('enchant model exposes the tool table and one efficiency type', () => {
   assert.equal(enchantModel.ENCHANT_LEVEL, 4);
   assert.equal(enchantModel.TOOLS.size, 10);
   assert.equal(enchantModel.TOOLS.get('minecraft:iron_pickaxe').name, 'Iron Pickaxe');
   const first = enchantModel.getEfficiency();
   assert.equal(first.id, 'minecraft:efficiency');
   assert.equal(enchantModel.getEfficiency(), first, 'the enchantment type is built once');
});

test('enchant service adds efficiency IV and the lore marker', (t) => {
   captureConsole(t);
   const enchants = [];
   let lore = null;
   const clone = {
      getComponent: () => ({ addEnchantment: (entry) => enchants.push(entry) }),
      setLore: (lines) => {
         lore = lines;
      },
   };

   const result = enchantService.buildEnchantedItem({ clone: () => clone }, ['§7Mined']);

   assert.equal(result, clone);
   assert.deepEqual(enchants, [{ type: enchantModel.getEfficiency(), level: 4 }]);
   assert.deepEqual(lore, ['§7Mined', '§7[UHCRUN]']);
});

test('enchant service returns null without an enchantable slot or on error', (t) => {
   const { errors } = captureConsole(t);

   assert.equal(enchantService.buildEnchantedItem({ clone: () => ({ getComponent: () => undefined, setLore() {} }) }, []), null);

   const broken = {
      clone: () => ({
         getComponent: () => ({
            addEnchantment() {
               throw new Error('no slot');
            },
         }),
         setLore() {},
      }),
   };
   assert.equal(enchantService.buildEnchantedItem(broken, []), null);
   assert.ok(errors.some((text) => text.includes('Failed to add enchantment')));
});

// --- fishing-hod --------------------------------------------------------

test('fishing model keeps the hook constants', () => {
   assert.equal(fishingModel.HOOK_ID, 'minecraft:fishing_hook');
   assert.equal(fishingModel.KB_H, 1.25);
   assert.equal(fishingModel.KB_V, 0.38);
});

test('fishing service only accepts two different valid players', () => {
   const a = fighter('fish-a');
   const b = fighter('fish-b');

   assert.equal(fishingService.isValidPvP(b, a), true);
   assert.equal(fishingService.isValidPvP(a, a), false, 'same player is not pvp');
   assert.equal(fishingService.isValidPvP(makePlayer({ typeId: 'minecraft:zombie' }), a), false);
   assert.ok(!fishingService.isValidPvP(makePlayer({ isValid: false }), a));
   assert.ok(!fishingService.isValidPvP(undefined, a));
});

test('fishing service pulls the target toward the source direction', () => {
   const pushes = [];
   const target = fighter('fish-target', { applyKnockback: (dir, vertical) => pushes.push({ dir, vertical }) });
   const source = fighter('fish-source', { getViewDirection: () => ({ x: 1, y: 0, z: 0 }) });

   fishingService.applyKnockback(target, source);

   assert.equal(pushes.length, 1);
   assert.equal(pushes[0].dir.x, 1.25);
   assert.equal(pushes[0].dir.z, 0);
   assert.equal(pushes[0].vertical, 0.38);

   fishingService.applyKnockback(target, fighter('fish-other', { typeId: 'minecraft:zombie' }));
   assert.equal(pushes.length, 1, 'non-player source is ignored');
});

// --- item-consume-effects -----------------------------------------------

test('consume service knows the cooked food list', () => {
   assert.equal(consumeService.isCookedFood('minecraft:cooked_beef'), true);
   assert.equal(consumeService.isCookedFood('minecraft:cooked_cod'), true);
   assert.equal(consumeService.isCookedFood('minecraft:apple'), false);
   assert.equal(consumeService.isCookedFood(null), false);
   assert.equal(consumeModel.COOKED_FOOD.effect.id, 'regeneration');
});

test('consume service applies the effect only for cooked food', (t) => {
   captureConsole(t);
   const effects = [];
   const player = fighter('food-1', { addEffect: (id, duration, options) => effects.push({ id, duration, options }) });

   consumeService.handleConsume(player, { typeId: 'minecraft:cooked_beef' });
   __test.advanceTicks(1);
   assert.equal(effects.length, 1);
   assert.equal(effects[0].id, 'regeneration');
   assert.equal(effects[0].duration, 200);
   assert.deepEqual(effects[0].options, { amplifier: 1, showParticles: false });

   assert.doesNotThrow(() => consumeService.handleConsume(null, null));
   assert.doesNotThrow(() => consumeService.handleConsume(player, undefined));
   consumeService.applyCookedEffect(makePlayer({ isValid: false }));
   __test.advanceTicks(1);
   assert.equal(effects.length, 1);
});

// --- item-pickup --------------------------------------------------------

test('item pickup model keeps the smelt table and pending cap', () => {
   assert.equal(pickupModel.SMELT_TYPES.size, 3);
   assert.equal(pickupModel.SMELT['minecraft:raw_iron'], 'minecraft:iron_ingot');
   assert.equal(pickupModel.PENDING_MAX, 32);
   assert.ok(pickupModel.pendingList);
});

test('item pickup finds the pending entry for a player', (t) => {
   t.after(() => pickupModel.pendingList.clear());
   pickupModel.pendingList.clear();

   const entry = { id: 'pick-find', player: fighter('pick-find'), types: new Set() };
   pickupModel.pendingList.push(entry);

   assert.equal(pickupService.findEntry('pick-find'), entry);
   assert.equal(pickupService.findEntry('missing'), null);
});

test('item pickup smelts the inventory and drops the leftover', (t) => {
   t.after(() => {
      inventoryCache.clear();
      pickupModel.pendingList.clear();
      pickupModel.flushScheduled = false;
   });
   captureConsole(t);
   inventoryCache.clear();

   const written = [];
   const added = [];
   const spawned = [];
   const bars = [];
   const container = {
      size: 2,
      getItem: (slot) => (slot === 0 ? new ItemStack('minecraft:raw_gold', 70) : undefined),
      setItem: (slot, item) => written.push({ slot, item }),
      addItem: (item) => {
         added.push(item);
         return item.amount > 64 ? new ItemStack('minecraft:gold_ingot', item.amount - 64) : undefined;
      },
   };
   let xp = 0;
   const player = fighter('pick-smelt', {
      getComponent: (id) => (id === 'minecraft:inventory' ? { container } : undefined),
      addExperience: (amount) => (xp += amount),
      onScreenDisplay: { setActionBar: (text) => bars.push(text) },
      dimension: { spawnItem: (stack) => spawned.push(stack) },
   });

   pickupService.smeltPlayer({ id: player.id, player, types: new Set(['minecraft:raw_gold']) });
   __test.advanceTicks(1);

   assert.deepEqual(written, [{ slot: 0, item: undefined }]);
   assert.equal(added.length, 1);
   assert.equal(added[0].typeId, 'minecraft:gold_ingot');
   assert.equal(added[0].amount, 70);
   assert.equal(spawned.length, 1, 'the leftover above 64 is dropped');
   assert.equal(spawned[0].amount, 6);
   assert.equal(xp, 140);
   assert.ok(bars.some((text) => text.includes('70')));
});

test('item pickup schedules one flush per burst', (t) => {
   t.after(() => {
      pickupModel.pendingList.clear();
      pickupModel.flushScheduled = false;
   });
   pickupModel.pendingList.clear();
   pickupModel.flushScheduled = false;

   const player = fighter('pick-flush');
   pickupService.scheduleFlushed();
   assert.equal(pickupModel.flushScheduled, true);

   __test.advanceTicks(1);
   assert.equal(pickupModel.flushScheduled, false);
});

test('item pickup ignores non-players and non-smeltable items', (t) => {
   t.after(() => {
      pickupModel.pendingList.clear();
      pickupModel.flushScheduled = false;
   });
   pickupModel.pendingList.clear();
   pickupModel.flushScheduled = false;

   pickupService.onPickup({ entity: makePlayer({ typeId: 'minecraft:zombie' }), items: [new ItemStack('minecraft:raw_iron', 1)] });
   assert.equal(pickupModel.pendingList.length, 0);

   pickupService.onPickup({ entity: fighter('pick-2'), items: [new ItemStack('minecraft:stone', 1)] });
   assert.equal(pickupModel.pendingList.length, 0);

   pickupService.onPickup({ entity: fighter('pick-3'), items: [] });
   assert.equal(pickupModel.pendingList.length, 0);
});

// --- knockback ----------------------------------------------------------

test('knockback model keeps the throttle window', () => {
   assert.equal(knockbackModel.KB_WINDOW_TICKS, 2);
   assert.equal(knockbackModel.PLAYER, 'minecraft:player');
   assert.ok(knockbackModel.kbThrottle);
});

test('knockback service rejects invalid pairs and missing locations', (t) => {
   t.after(() => knockbackModel.kbThrottle.clear());
   knockbackModel.kbThrottle.clear();

   assert.equal(knockbackService.applyKnockback(makePlayer({ isValid: false }), fighter('kb-a')), false);
   assert.equal(knockbackService.applyKnockback(fighter('kb-b'), null), false);
   assert.equal(knockbackService.applyKnockback(fighter('kb-c', { location: undefined }), fighter('kb-d')), false);
});

test('knockback service pushes once per window and can clean up', (t) => {
   t.after(() => knockbackModel.kbThrottle.clear());
   knockbackModel.kbThrottle.clear();

   const pushes = [];
   const victim = fighter('kb-victim', { applyKnockback: (dir, vertical) => pushes.push({ dir, vertical }) });
   const attacker = fighter('kb-attacker', { location: { x: 4, y: 64, z: 0 } });

   assert.equal(knockbackService.applyKnockback(victim, attacker), true);
   assert.equal(pushes[0].dir.x, -0.18);

   assert.equal(knockbackService.applyKnockback(victim, attacker), false, 'cooldown blocks the second push');
   assert.equal(pushes.length, 1);

   knockbackService.cleanup(victim.id);
   assert.equal(knockbackModel.kbThrottle.has(victim.id), false);
});

// --- plate-knockback ----------------------------------------------------

test('plate model lists the plates and cycles the sounds', () => {
   assert.equal(plateModel.PLATE_TYPES.has('minecraft:stone_pressure_plate'), true);
   assert.equal(plateModel.PLATE_TYPES.has('minecraft:stone'), false);
   assert.deepEqual(plateModel.PLATE, { horizontal: 0.35, vertical: 1.2 });

   const sounds = plateModel.SOUNDS.map(() => plateModel.soundCycle.next());
   assert.deepEqual(sounds, plateModel.SOUNDS, 'one full cycle');
   assert.equal(plateModel.soundCycle.next(), plateModel.SOUNDS[0], 'wraps around');
});

// --- projectile-hit-sounds ---------------------------------------------

test('projectile model lists the counted projectiles', () => {
   assert.equal(projectileModel.PROJECTILES.has('minecraft:arrow'), true);
   assert.equal(projectileModel.PROJECTILES.has('minecraft:brown_egg'), true);
   assert.equal(projectileModel.PROJECTILES.has('minecraft:minecart'), false);
});

test('projectile service resolves shooter and target with fallbacks', (t) => {
   captureConsole(t);
   const shooter = fighter('proj-shooter');

   assert.equal(projectileService.resolveShooter({ source: shooter }), shooter);
   assert.equal(
      projectileService.resolveShooter({ projectile: { getComponent: () => ({ owner: shooter }) } }),
      shooter,
      'falls back to the projectile owner',
   );
   assert.equal(
      projectileService.resolveShooter({
         projectile: {
            getComponent() {
               throw new Error('gone');
            },
         },
      }),
      null,
   );

   const target = fighter('proj-target');
   assert.equal(projectileService.resolveTarget({ getEntityHit: () => ({ entity: target }) }), target);
   assert.equal(projectileService.resolveTarget({ getEntityHit: () => undefined }), undefined);
   assert.equal(
      projectileService.resolveTarget({
         getEntityHit() {
            throw new Error('gone');
         },
      }),
      null,
   );
});

test('projectile service plays the hit sound and the distance bar', (t) => {
   captureConsole(t);
   const hitSounds = [];
   const mobSounds = [];
   const missSounds = [];
   const bars = [];
   const shooter = fighter('proj-sound', {
      playSound: (sound) => hitSounds.push(sound),
      onScreenDisplay: { setActionBar: (text) => bars.push(text) },
   });
   const mobShooter = fighter('proj-mob', {
      playSound: (sound) => mobSounds.push(sound),
      onScreenDisplay: { setActionBar: () => assert.fail('a mob target must not show the bar') },
   });
   const misser = fighter('proj-miss', { playSound: (sound) => missSounds.push(sound) });

   projectileService.playHitSound(shooter, fighter('proj-hit'), 10);
   projectileService.playHitSound(mobShooter, makePlayer({ typeId: 'minecraft:zombie' }), 4);
   projectileService.playHitSound(makePlayer({ isValid: false }), fighter('proj-skip'), 4);
   projectileService.playMissSound(misser);
   projectileService.playMissSound(makePlayer({ isValid: false }));
   __test.advanceTicks(1);

   assert.deepEqual(hitSounds, ['random.orb'], 'an invalid shooter gets no sound');
   assert.deepEqual(mobSounds, ['random.orb'], 'a mob hit still plays the sound');
   assert.deepEqual(missSounds, ['random.orb']);
   assert.deepEqual(bars, ['proj-hit §7(§b10.0m§7)'], 'only a player target shows the bar');
});

// --- tnt-instant --------------------------------------------------------

test('tnt model keeps the cooldown and the per-tick limit', () => {
   assert.equal(tntModel.TNT, 'minecraft:tnt');
   assert.equal(tntModel.TNT_COOLDOWN_TICKS, 2);
   assert.equal(tntModel.TNT_GLOBAL_PER_TICK, 8);
   assert.deepEqual(tntModel.TNT_SPAWN_OFFSET, { x: 0.5, y: 0.4, z: 0.5 });
});

function tntBlock(spawns, cleared, error = null) {
   return {
      location: { x: 1, y: 64, z: 1 },
      dimension: {
         spawnEntity(typeId, location) {
            if (error) throw error;
            spawns.push({ typeId, location });
            return { isValid: true };
         },
         spawnParticle() {},
      },
      setType(type) {
         cleared.push(type);
      },
   };
}

test('tnt service places one tnt per cooldown window', (t) => {
   t.after(() => {
      tntModel.cdMap.clear();
   });
   captureConsole(t);
   tntModel.cdMap.clear();
   tntModel.tntGlobalTick = -1;
   tntModel.tntGlobalCount = 0;

   const spawns = [];
   const cleared = [];
   const block = tntBlock(spawns, cleared);
   const player = fighter('tnt-1');

   tntService.placeTnt(block, player);
   assert.equal(spawns.length, 1);
   assert.deepEqual(spawns[0].location, { x: 1.5, y: 64.4, z: 1.5 });
   assert.deepEqual(cleared, ['minecraft:air']);

   tntService.placeTnt(block, player);
   assert.equal(spawns.length, 1, 'cooldown blocks the second tnt');

   tntService.placeTnt(block, makePlayer({ isValid: false }));
   assert.equal(spawns.length, 1, 'invalid player is ignored');
});

test('tnt service stops at the global per-tick limit', (t) => {
   t.after(() => {
      tntModel.cdMap.clear();
   });
   captureConsole(t);
   tntModel.cdMap.clear();
   tntModel.tntGlobalTick = -1;
   tntModel.tntGlobalCount = 0;

   const spawns = [];
   const block = tntBlock(spawns, []);

   for (let i = 0; i < 9; i++) {
      tntService.placeTnt(block, fighter('tnt-global-' + i));
   }

   assert.equal(spawns.length, 8, 'limit is 8 tnt per tick');
});

test('tnt service logs a failed spawn and keeps the block', (t) => {
   const { errors } = captureConsole(t);
   tntModel.cdMap.clear();
   tntModel.tntGlobalTick = -1;
   tntModel.tntGlobalCount = 0;

   const cleared = [];
   tntService.placeTnt(tntBlock([], cleared, new Error('no space')), fighter('tnt-fail'));

   assert.deepEqual(cleared, []);
   assert.ok(errors.some((text) => text.includes('Failed to spawn TNT')));
});
