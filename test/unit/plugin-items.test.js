import test from 'node:test';
import assert from 'node:assert/strict';

import { ItemStack, __test } from './mock/minecraft-server.js';
import { makePlayer } from './support.js';

import autoSmelt, { isValidTool } from '../../behavior_packs/uhcrun-b/scripts/plugin/auto-smelt/Service.js';
import autoSmeltModel from '../../behavior_packs/uhcrun-b/scripts/plugin/auto-smelt/Model.js';
import axeService from '../../behavior_packs/uhcrun-b/scripts/plugin/axe/Service.js';
import axeOptions from '../../behavior_packs/uhcrun-b/scripts/plugin/axe/Model.js';
import axeController from '../../behavior_packs/uhcrun-b/scripts/plugin/axe/Controller.js';
import enchantController from '../../behavior_packs/uhcrun-b/scripts/plugin/enchant/Controller.js';
import consumeController from '../../behavior_packs/uhcrun-b/scripts/plugin/item-consume-effects/Controller.js';
import consumeModel from '../../behavior_packs/uhcrun-b/scripts/plugin/item-consume-effects/Model.js';
import pickupController from '../../behavior_packs/uhcrun-b/scripts/plugin/item-pickup/Controller.js';
import tntController from '../../behavior_packs/uhcrun-b/scripts/plugin/tnt-instant/Controller.js';
import { inventoryCache } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';

function withInventory(overrides = {}, container = null) {
   const player = makePlayer(overrides);
   if (container) player.getComponent = (id) => (id === 'minecraft:inventory' ? { container } : undefined);
   return player;
}

test('auto-smelt tool check maps each action to the right tool', () => {
   assert.equal(isValidTool('minecraft:iron_pickaxe', autoSmeltModel.ACTION.SMELT), true);
   assert.equal(isValidTool('minecraft:iron_shovel', autoSmeltModel.ACTION.SMELT), false);
   assert.equal(isValidTool('minecraft:iron_shovel', autoSmeltModel.ACTION.GRAVEL), true);
   assert.equal(isValidTool('minecraft:iron_pickaxe', autoSmeltModel.ACTION.GRAVEL), false);
   assert.equal(isValidTool('minecraft:air', autoSmeltModel.ACTION.EFFECT), true);
});

test('auto-smelt turns a raw ore drop into an ingot and xp', () => {
   const spawned = [];
   const removed = [];
   const dimension = { spawnItem: (stack) => spawned.push(stack) };
   const entity = {
      id: 'drop-1',
      isValid: true,
      location: { x: 0, y: 64, z: 0 },
      getComponent: () => ({ itemStack: new ItemStack('minecraft:raw_iron', 3) }),
      remove: () => removed.push(true),
   };

   const result = autoSmelt.processItem(entity, autoSmeltModel.ACTION.SMELT, makePlayer({ id: 'smelt-1' }), dimension);

   assert.equal(spawned.length, 1);
   assert.equal(spawned[0].typeId, 'minecraft:iron_ingot');
   assert.equal(spawned[0].amount, 3);
   assert.deepEqual(removed, [true]);
   assert.ok(result.xp >= 3 && result.xp <= 12);
});

test('auto-smelt turns flint into arrows and ignores unknown drops', () => {
   const spawned = [];
   const dimension = { spawnItem: (stack) => spawned.push(stack) };
   const flint = {
      id: 'drop-2',
      isValid: true,
      location: { x: 0, y: 64, z: 0 },
      getComponent: () => ({ itemStack: new ItemStack('minecraft:flint', 2) }),
      remove: () => {},
   };

   autoSmelt.processItem(flint, autoSmeltModel.ACTION.SMELT, makePlayer({ id: 'smelt-2' }), dimension);
   assert.equal(spawned[0].typeId, 'minecraft:arrow');
   assert.equal(spawned[0].amount, 2);

   const stone = {
      id: 'drop-3',
      isValid: true,
      location: { x: 0, y: 64, z: 0 },
      getComponent: () => ({ itemStack: new ItemStack('minecraft:stone', 1) }),
      remove: () => assert.fail('unknown drops must stay'),
   };
   const result = autoSmelt.processItem(stone, autoSmeltModel.ACTION.SMELT, makePlayer({ id: 'smelt-3' }), dimension);
   assert.deepEqual(result, { xp: 0, lapis: null });
});

test('axe trunk scan walks up to the first non-log block', () => {
   const logs = { 64: 'minecraft:oak_log', 65: 'minecraft:oak_log', 66: 'minecraft:stone' };
   const dimension = {
      id: 'overworld',
      getBlock: (loc) => (logs[loc.y] ? { isValid: true, typeId: logs[loc.y] } : undefined),
   };
   const out = [];

   axeService.scanTrunk(dimension, 0, 64, 0, 'minecraft:oak_log', 1, out);

   assert.deepEqual(out, [0, 64, 0, 0, 65, 0]);
});

test('axe controller ignores non-axe hits and enforces the cooldown', () => {
   axeOptions.lastEnqueueTick.clear();
   axeOptions.playerJobCount.clear();
   axeOptions.jobQueue.clear();
   axeOptions.activeJobs = 0;

   const container = {
      getItem: () => ({ typeId: 'minecraft:iron_axe' }),
      setItem: () => {},
   };
   const player = withInventory({ id: 'axe-1', selectedSlotIndex: 0 }, container);
   const dimension = { id: 'overworld', getBlock: () => undefined };

   const event = {
      player,
      brokenBlockPermutation: { type: { id: 'minecraft:oak_log' } },
      block: { isValid: true, location: { x: 0, y: 64, z: 0 }, dimension },
   };

   axeController.onPlayerBreakBlock(event);
   assert.equal(axeOptions.enqueueCooldown.remaining('axe-1', 0) > 0, true, 'job was accepted');

   axeController.onPlayerBreakBlock(event);
   assert.equal(axeOptions.playerJobCount.get('axe-1'), undefined, 'second hit is on cooldown');

   axeController.onPlayerLeave({ playerId: 'axe-1' });
   axeController.onPlayerBreakBlock({ ...event, brokenBlockPermutation: { type: { id: 'minecraft:stone' } } });
});

test('enchant adds efficiency IV once and marks the lore', () => {
   const enchanted = [];
   const equipped = [];
   let lore = [];
   const item = {
      typeId: 'minecraft:iron_pickaxe',
      getLore: () => lore,
      clone() {
         return {
            getComponent: () => ({ addEnchantment: (entry) => enchanted.push(entry) }),
            setLore: (lines) => {
               lore = lines;
            },
         };
      },
   };
   const equip = {
      getEquipment: () => item,
      setEquipment: (slot, next) => equipped.push({ slot, next }),
   };
   const player = makePlayer({ id: 'ench-1', getComponent: (id) => (id === 'minecraft:equippable' ? equip : undefined) });

   enchantController.onPlayerHotbarSelectedSlotChange({ player });

   assert.equal(enchanted.length, 1);
   assert.equal(enchanted[0].type.id, 'minecraft:efficiency');
   assert.equal(enchanted[0].level, 4);
   assert.equal(equipped.length, 1);
   assert.ok(lore.includes('§7[UHCRUN]'));

   enchantController.onPlayerHotbarSelectedSlotChange({ player });
   assert.equal(enchanted.length, 1, 'cooldown blocks an immediate second enchant');

   enchantController.onPlayerLeave({ playerId: 'ench-1' });
});

test('item pickup smelts raw ore inside the inventory', (t) => {
   t.after(() => {
      inventoryCache.clear();
      __test.reset();
   });
   inventoryCache.clear();

   const written = [];
   const added = [];
   const container = {
      size: 2,
      getItem: (slot) => (slot === 0 ? new ItemStack('minecraft:raw_iron', 2) : undefined),
      setItem: (slot, item) => written.push({ slot, item }),
      addItem: (item) => {
         added.push(item);
      },
   };
   let xp = 0;
   const player = withInventory({ id: 'pick-1', addExperience: (amount) => (xp += amount) }, container);

   pickupController.onEntityItemPickup({ entity: player, items: [new ItemStack('minecraft:raw_iron', 2)] });
   __test.advanceTicks(2);

   assert.deepEqual(written, [{ slot: 0, item: undefined }]);
   assert.equal(added.length, 1);
   assert.equal(added[0].typeId, 'minecraft:iron_ingot');
   assert.equal(added[0].amount, 2);
   assert.equal(xp, 4);
});

test('cooked food applies the regeneration effect', (t) => {
   t.after(() => __test.reset());
   const effects = [];
   const bars = [];
   const player = makePlayer({
      id: 'food-1',
      addEffect: (id, duration, options) => effects.push({ id, duration, options }),
      onScreenDisplay: { setActionBar: (text) => bars.push(text) },
   });

   consumeController.onItemCompleteUse({ source: player, itemStack: new ItemStack('minecraft:cooked_beef', 1) });
   __test.advanceTicks(1);

   assert.equal(effects.length, 1);
   assert.equal(effects[0].id, consumeModel.COOKED_FOOD.effect.id);
   assert.ok(bars.some((text) => text.includes('Regeneration')));

   consumeController.onItemCompleteUse({ source: player, itemStack: new ItemStack('minecraft:apple', 1) });
   __test.advanceTicks(1);
   assert.equal(effects.length, 1, 'raw food gives no effect');
});

test('tnt place spawns the entity once and clears the block', (t) => {
   t.after(() => __test.reset());

   const spawned = [];
   const cleared = [];
   const blocks = [];
   const dimension = {
      spawnEntity: (typeId, location) => {
         spawned.push({ typeId, location });
         return { isValid: true };
      },
      spawnParticle: (name) => blocks.push(name),
   };
   const player = makePlayer({ id: 'tnt-1' });

   const block = {
      typeId: 'minecraft:tnt',
      location: { x: 1, y: 64, z: 1 },
      dimension,
      setType: (type) => cleared.push(type),
   };

   tntController.onPlayerPlaceBlock({ block, player });
   assert.equal(spawned.length, 1);
   assert.equal(spawned[0].typeId, 'minecraft:tnt');
   assert.deepEqual(cleared, ['minecraft:air']);

   tntController.onPlayerPlaceBlock({ block, player });
   assert.equal(spawned.length, 1, 'cooldown blocks a second tnt in the same tick');

   tntController.onPlayerLeave({ playerId: 'tnt-1' });
});
