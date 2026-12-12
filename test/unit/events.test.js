import test from 'node:test';
import assert from 'node:assert/strict';

import { __test, makeDimension } from './mock/minecraft-server.js';
import { captureConsole, makePlayer } from './support.js';

// Importing an event file registers its subscription. All 20 files are
// imported once here, then each test fires its event through the stub bus.
import '../../behavior_packs/uhcrun-b/scripts/events/system-runInterval.js';
import '../../behavior_packs/uhcrun-b/scripts/events/system-startup.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-entityDie.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-entityHitEntity.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-entityHurt.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-entityItemPickup.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-entitySpawn.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-itemCompleteUse.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-itemUse.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-playerBreakBlock.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-playerBreakBlockAfter.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-playerHotbarSelectedSlotChange.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-playerInteractWithBlock.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-playerInteractWithEntity.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-playerLeave.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-playerPlaceBlock.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-playerPlaceBlockAfter.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-playerSpawn.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-pressurePlatePush.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-projectileHitEntity.js';

const overworld = makeDimension('overworld');

function makeAttacker(id = 'attacker') {
   return makePlayer({ id, name: 'Attacker' });
}

function expectNoErrors(t, emit) {
   const { errors } = captureConsole(t);
   emit();
   assert.deepEqual(errors, [], 'unexpected error log: ' + errors.join(' | '));
}

test('every event file installs exactly one subscriber', () => {
   const after = [
      'entityDie',
      'entityHitEntity',
      'entityHurt',
      'entityItemPickup',
      'entitySpawn',
      'itemCompleteUse',
      'itemUse',
      'playerBreakBlock',
      'playerHotbarSelectedSlotChange',
      'playerLeave',
      'playerPlaceBlock',
      'playerSpawn',
      'pressurePlatePush',
      'projectileHitEntity',
   ];
   for (const name of after) {
      assert.equal(__test.listeners('afterEvents', name), 1, 'afterEvents.' + name);
   }

   assert.equal(__test.listeners('beforeEvents', 'playerBreakBlock'), 1);
   assert.equal(__test.listeners('beforeEvents', 'playerPlaceBlock'), 1);
   assert.equal(__test.listeners('beforeEvents', 'playerInteractWithBlock'), 1);
   assert.equal(__test.listeners('beforeEvents', 'playerInteractWithEntity'), 1);
});

test('startup registers the 10 addon commands', (t) => {
   const { errors } = captureConsole(t);
   const registered = [];

   __test.emitStartup({
      customCommandRegistry: {
         registerCommand(definition) {
            registered.push(definition.name);
            return true;
         },
      },
   });

   assert.deepEqual(
      registered,
      [
         'addon:uhcsetup',
         'addon:uhcreset',
         'addon:uhcstart',
         'addon:uhcend',
         'addon:tpa',
         'addon:gui',
         'addon:check',
         'addon:db',
         'addon:clear',
         'addon:clearall',
      ],
      'every addon command is registered, in CommandMap order',
   );
   assert.deepEqual(errors, []);
});

test('playerSpawn handler runs without errors', (t) => {
   expectNoErrors(t, () => __test.emit('afterEvents', 'playerSpawn', { player: makeAttacker(), initialSpawn: true }));
});

test('playerLeave handler runs without errors', (t) => {
   expectNoErrors(t, () => __test.emit('afterEvents', 'playerLeave', { playerId: 'gone', playerName: 'Gone' }));
});

test('entityDie handler runs without errors', (t) => {
   const dead = makeAttacker('dead');
   expectNoErrors(t, () =>
      __test.emit('afterEvents', 'entityDie', {
         deadEntity: dead,
         damageSource: { cause: 'entityAttack', damagingEntity: makeAttacker() },
      }),
   );
});

test('entityHurt handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('afterEvents', 'entityHurt', {
         hurtEntity: makePlayer({ id: 'victim' }),
         damage: 3,
         damageSource: { cause: 'entityAttack', damagingEntity: makeAttacker() },
      }),
   );
});

test('entityHitEntity handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('afterEvents', 'entityHitEntity', {
         damagingEntity: makeAttacker(),
         hitEntity: makePlayer({ id: 'target' }),
      }),
   );
});

test('entitySpawn handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('afterEvents', 'entitySpawn', {
         entity: { id: 'zombie-1', typeId: 'minecraft:zombie', isValid: true },
         cause: 'Spawned',
      }),
   );
});

test('entityItemPickup handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('afterEvents', 'entityItemPickup', {
         entity: makeAttacker(),
         item: { typeId: 'minecraft:compass', amount: 1 },
      }),
   );
});

test('itemUse handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('afterEvents', 'itemUse', { source: makeAttacker(), itemStack: { typeId: 'minecraft:compass' } }),
   );
});

test('itemCompleteUse handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('afterEvents', 'itemCompleteUse', {
         source: makeAttacker(),
         itemStack: { typeId: 'minecraft:golden_apple' },
      }),
   );
});

test('before playerBreakBlock handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('beforeEvents', 'playerBreakBlock', {
         player: makeAttacker(),
         block: { location: { x: 0, y: 64, z: 0 }, dimension: overworld, typeId: 'minecraft:stone' },
      }),
   );
});

test('after playerBreakBlock handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('afterEvents', 'playerBreakBlock', {
         player: makeAttacker(),
         brokenBlockPermutation: { type: { id: 'minecraft:iron_ore' } },
         block: { location: { x: 0, y: 64, z: 0 }, dimension: overworld, typeId: 'minecraft:iron_ore' },
      }),
   );
});

test('before playerPlaceBlock handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('beforeEvents', 'playerPlaceBlock', {
         player: makeAttacker(),
         block: { location: { x: 0, y: 64, z: 0 }, dimension: overworld, typeId: 'minecraft:tnt' },
      }),
   );
});

test('after playerPlaceBlock handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('afterEvents', 'playerPlaceBlock', {
         player: makeAttacker(),
         block: { location: { x: 0, y: 64, z: 0 }, dimension: overworld, typeId: 'minecraft:tnt' },
      }),
   );
});

test('before playerInteractWithBlock handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('beforeEvents', 'playerInteractWithBlock', {
         player: makeAttacker(),
         block: { location: { x: 0, y: 64, z: 0 }, dimension: overworld, typeId: 'minecraft:chest' },
         itemStack: { typeId: 'minecraft:compass' },
      }),
   );
});

test('before playerInteractWithEntity handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('beforeEvents', 'playerInteractWithEntity', {
         player: makeAttacker(),
         target: { id: 'npc-1', typeId: 'minecraft:npc', isValid: true },
      }),
   );
});

test('playerHotbarSelectedSlotChange handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('afterEvents', 'playerHotbarSelectedSlotChange', {
         player: makeAttacker(),
         slot: 1,
         previousSlot: 0,
         itemStack: { typeId: 'minecraft:compass' },
      }),
   );
});

test('projectileHitEntity handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('afterEvents', 'projectileHitEntity', {
         entityHit: { id: 'victim', typeId: 'minecraft:player', isValid: true },
         projectile: { id: 'proj', isValid: true, owner: makeAttacker(), location: { x: 0, y: 0, z: 0 } },
         source: makeAttacker(),
      }),
   );
});

test('pressurePlatePush handler runs without errors', (t) => {
   expectNoErrors(t, () =>
      __test.emit('afterEvents', 'pressurePlatePush', {
         sourceEntity: makeAttacker(),
         block: { location: { x: 0, y: 64, z: 0 }, dimension: overworld, typeId: 'minecraft:stone_pressure_plate' },
      }),
   );
});

test('the periodic jobs survive a few hundred ticks', (t) => {
   const { errors } = captureConsole(t);
   __test.advanceTicks(200);
   assert.deepEqual(errors, [], 'periodic job error: ' + errors.join(' | '));
});
