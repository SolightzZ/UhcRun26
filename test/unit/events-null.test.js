import test from 'node:test';
import assert from 'node:assert/strict';

import { __test } from './mock/minecraft-server.js';
import { silenceConsole } from './support.js';

// Load the real event files and send each one a null event. `runEventHandlers`
// must catch a handler that trips over the missing fields, so the game loop
// keeps running.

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

const SIGNALS = [
   ['afterEvents', 'entityDie'],
   ['afterEvents', 'entityHitEntity'],
   ['afterEvents', 'entityHurt'],
   ['afterEvents', 'entityItemPickup'],
   ['afterEvents', 'entitySpawn'],
   ['afterEvents', 'playerBreakBlock'],
   ['afterEvents', 'itemCompleteUse'],
   ['afterEvents', 'itemUse'],
   ['afterEvents', 'playerHotbarSelectedSlotChange'],
   ['afterEvents', 'playerLeave'],
   ['afterEvents', 'playerSpawn'],
   ['afterEvents', 'pressurePlatePush'],
   ['afterEvents', 'projectileHitEntity'],
   ['beforeEvents', 'playerBreakBlock'],
   ['beforeEvents', 'playerInteractWithBlock'],
   ['beforeEvents', 'playerInteractWithEntity'],
   ['beforeEvents', 'playerPlaceBlock'],
];

// A null event is not a real game situation: handlers may crash on the missing
// fields, and runEventHandlers() catches that (see util.test.js). This file only
// checks the guarantee the game loop needs: the emit does not throw out of the
// event file, and the subscriber is still there for the next event.
for (const [kind, name] of SIGNALS) {
   test('a null event on ' + kind + '.' + name + ' does not throw or unsubscribe', (t) => {
      silenceConsole(t);
      assert.equal(__test.listeners(kind, name), 1, kind + '.' + name + ' has one subscriber');
      assert.doesNotThrow(() => __test.emit(kind, name, null));
      assert.equal(__test.listeners(kind, name), 1, 'a null event must not remove the subscriber');
   });
}

test('a null startup payload does not throw', (t) => {
   silenceConsole(t);
   assert.doesNotThrow(() => __test.emitStartup(null));
});

test('the event files still survive nulls with the same subscriptions', (t) => {
   silenceConsole(t);
   const before = SIGNALS.map(([kind, name]) => __test.listeners(kind, name));
   for (const [kind, name] of SIGNALS) __test.emit(kind, name, null);
   const after = SIGNALS.map(([kind, name]) => __test.listeners(kind, name));
   assert.deepEqual(after, before, 'a null event must not remove a subscriber');
});
