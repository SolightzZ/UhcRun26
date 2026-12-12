import test from 'node:test';
import assert from 'node:assert/strict';

import { Cooldown } from '../../behavior_packs/uhcrun-b/scripts/shared/components/Cooldown.js';
import { wearHeldItem } from '../../behavior_packs/uhcrun-b/scripts/shared/components/HeldItem.js';
import { createSoundCycle } from '../../behavior_packs/uhcrun-b/scripts/shared/components/SoundCycle.js';
import { captureConsole } from './support.js';

test('Cooldown blocks a key until the window has passed', () => {
   const cooldown = new Cooldown(5);

   assert.equal(cooldown.ready('a', 10), true);
   assert.equal(cooldown.ready('a', 12), false);
   assert.equal(cooldown.ready('b', 12), true, 'other keys are independent');
   assert.equal(cooldown.ready('a', 15), true, 'window edge is inclusive');

   assert.equal(cooldown.remaining('a', 16), 4);
   assert.equal(cooldown.remaining('missing', 16), 0);

   cooldown.clear('a');
   assert.equal(cooldown.remaining('a', 16), 0);
   assert.equal(cooldown.ready('a', 16), true);
});

test('Cooldown rejects a missing key and accepts a zero window', () => {
   const cooldown = new Cooldown(5);
   assert.equal(cooldown.ready(undefined, 1), false);

   const instant = new Cooldown(0);
   assert.equal(instant.ready('a', 1), true);
   assert.equal(instant.ready('a', 1), true);
});

test('createSoundCycle walks the list and wraps around', () => {
   const cycle = createSoundCycle(['a', 'b', 'c']);

   assert.equal(cycle.size, 3);
   assert.equal(cycle.next(), 'a');
   assert.equal(cycle.next(), 'b');
   assert.equal(cycle.next(), 'c');
   assert.equal(cycle.next(), 'a');
});

test('createSoundCycle returns undefined for an empty list', () => {
   assert.equal(createSoundCycle().next(), undefined);
   assert.equal(createSoundCycle([]).size, 0);
});

function makeHeldItem(damage, maxDurability) {
   const durability = { damage, maxDurability };
   return {
      typeId: 'minecraft:iron_axe',
      durability,
      getComponent: (type) => (type === 'minecraft:durability' ? durability : undefined),
   };
}

test('wearHeldItem adds damage and writes the item back', () => {
   const item = makeHeldItem(2, 20);
   const written = [];
   const container = { getItem: () => item, setItem: (slot, value) => written.push([slot, value]) };
   const player = { isValid: true, selectedSlotIndex: 0 };

   assert.equal(wearHeldItem(container, player, 3), true);
   assert.equal(item.durability.damage, 5);
   assert.equal(written.length, 1);
   assert.equal(written[0][1], item);
});

test('wearHeldItem removes the item and plays a sound when it breaks', () => {
   const item = makeHeldItem(19, 20);
   const written = [];
   const container = { getItem: () => item, setItem: (slot, value) => written.push([slot, value]) };
   const player = { isValid: true, selectedSlotIndex: 0 };

   assert.equal(wearHeldItem(container, player, 5), false);
   assert.equal(item.durability.damage, 20);
   assert.deepEqual(written, [[0, undefined]]);
});

test('wearHeldItem skips an item without durability or with another id', () => {
   const noDurability = { typeId: 'minecraft:iron_axe', getComponent: () => undefined };
   const container = { getItem: () => noDurability, setItem: () => assert.fail('should not write') };
   const player = { isValid: true, selectedSlotIndex: 0 };

   assert.equal(wearHeldItem(container, player, 1), true);
   assert.equal(wearHeldItem(container, player, 1, { typeId: 'minecraft:fishing_rod' }), false);
   assert.equal(wearHeldItem(container, { isValid: false }, 1), false);
   assert.equal(wearHeldItem(container, player, 0), false);
});

test('wearHeldItem logs and returns false when the container throws', (t) => {
   const { errors } = captureConsole(t);
   const container = {
      getItem: () => {
         throw new Error('container gone');
      },
      setItem: () => {},
   };

   assert.equal(wearHeldItem(container, { isValid: true, selectedSlotIndex: 0 }, 1), false);
   assert.equal(errors.length, 1);
});
