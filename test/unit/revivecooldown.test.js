import test from 'node:test';
import assert from 'node:assert/strict';

import { system, __test } from './mock/minecraft-server.js';
import { REVIVE_COOLDOWN_TICKS, reviverCooldown } from '../../behavior_packs/uhcrun-b/scripts/features/revive/State_Revive.js';
import { notifyReviverCooldown } from '../../behavior_packs/uhcrun-b/scripts/features/revive/ReviveCooldown.js';
import { makePlayer } from './support.js';

function makeReviver() {
   const messages = [];
   const player = makePlayer({ id: 'reviver-1', sendMessage: (message) => messages.push(message) });
   return { player, messages };
}

test('notifyReviverCooldown returns false when no cooldown is set', (t) => {
   t.after(() => {
      reviverCooldown.clear();
      __test.reset();
   });
   __test.reset();
   reviverCooldown.clear();

   const { player, messages } = makeReviver();
   assert.equal(notifyReviverCooldown(player), false);
   assert.equal(messages.length, 0);
});

test('notifyReviverCooldown reports the remaining seconds', (t) => {
   t.after(() => {
      reviverCooldown.clear();
      __test.reset();
   });
   __test.reset();
   reviverCooldown.clear();

   const { player, messages } = makeReviver();
   reviverCooldown.set(player.id, system.currentTick - (REVIVE_COOLDOWN_TICKS - 25));

   assert.equal(notifyReviverCooldown(player), true);
   assert.equal(messages.length, 1);
   assert.match(messages[0], /2 วินาที/);
});

test('an expired cooldown is cleared and reported as ready', (t) => {
   t.after(() => {
      reviverCooldown.clear();
      __test.reset();
   });
   __test.reset();
   reviverCooldown.clear();

   const { player, messages } = makeReviver();
   reviverCooldown.set(player.id, system.currentTick - REVIVE_COOLDOWN_TICKS);

   assert.equal(notifyReviverCooldown(player), false);
   assert.equal(reviverCooldown.has(player.id), false);
   assert.equal(messages.length, 0);
});

test('the cooldown runs out as ticks pass', (t) => {
   t.after(() => {
      reviverCooldown.clear();
      __test.reset();
   });
   __test.reset();
   reviverCooldown.clear();

   const { player } = makeReviver();
   reviverCooldown.set(player.id, system.currentTick - (REVIVE_COOLDOWN_TICKS - 10));

   assert.equal(notifyReviverCooldown(player), true);

   __test.advanceTicks(10);
   assert.equal(notifyReviverCooldown(player), false);
   assert.equal(reviverCooldown.has(player.id), false);
});
