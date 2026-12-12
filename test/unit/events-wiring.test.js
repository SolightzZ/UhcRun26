import test from 'node:test';
import assert from 'node:assert/strict';

import { __test } from './mock/minecraft-server.js';
import { makePlayer } from './support.js';
import { labels, loadEvent } from './event-stubs.js';
import cacheRegistry from '../../behavior_packs/uhcrun-b/scripts/shared/CacheRegistry.js';

// Every event file is loaded with its feature modules replaced by spies, so the
// test sees the exact function it called and the exact event object it passed.
// `expect` lists the calls in order as `<script path>#<function name>`.

const CASES = [
   {
      file: 'world-entityDie.js',
      kind: 'afterEvents',
      event: 'entityDie',
      stubs: { 'features/team/TeamManager.js': { named: ['HandlerOnDeath'] } },
      expect: ['features/team/TeamManager.js#HandlerOnDeath'],
   },
   {
      file: 'world-entityHitEntity.js',
      kind: 'afterEvents',
      event: 'entityHitEntity',
      stubs: { 'plugin/anticheat-cps/Controller.js': { default: true } },
      expect: ['plugin/anticheat-cps/Controller.js#onEntityHitEntity'],
   },
   {
      file: 'world-entityHurt.js',
      kind: 'afterEvents',
      event: 'entityHurt',
      stubs: {
         'features/death/DeathManager.js': { named: ['HandlerOnHurt'] },
         'plugin/knockback/Controller.js': { default: true },
      },
      expect: ['features/death/DeathManager.js#HandlerOnHurt', 'plugin/knockback/Controller.js#onEntityHurt'],
   },
   {
      file: 'world-entityItemPickup.js',
      kind: 'afterEvents',
      event: 'entityItemPickup',
      stubs: { 'plugin/item-pickup/Controller.js': { default: true } },
      expect: ['plugin/item-pickup/Controller.js#onEntityItemPickup'],
   },
   {
      file: 'world-entitySpawn.js',
      kind: 'afterEvents',
      event: 'entitySpawn',
      stubs: { 'plugin/block-interact-guard/Controller.js': { default: true } },
      expect: ['plugin/block-interact-guard/Controller.js#onEntitySpawn'],
   },
   {
      file: 'world-itemCompleteUse.js',
      kind: 'afterEvents',
      event: 'itemCompleteUse',
      stubs: { 'plugin/item-consume-effects/Controller.js': { default: true } },
      expect: ['plugin/item-consume-effects/Controller.js#onItemCompleteUse'],
   },
   {
      file: 'world-itemUse.js',
      kind: 'afterEvents',
      event: 'itemUse',
      stubs: { 'features/team/TeamManager.js': { named: ['HandlerRevive'] } },
      expect: ['features/team/TeamManager.js#HandlerRevive'],
   },
   {
      file: 'world-playerBreakBlock.js',
      kind: 'beforeEvents',
      event: 'playerBreakBlock',
      stubs: { 'features/border/BorderManager.js': { default: true } },
      expect: ['features/border/BorderManager.js#handlePlayerBreakBlock'],
   },
   {
      file: 'world-playerBreakBlockAfter.js',
      kind: 'afterEvents',
      event: 'playerBreakBlock',
      stubs: {
         'plugin/axe/Controller.js': { default: true },
         'plugin/auto-smelt/Controller.js': { default: true },
      },
      expect: ['plugin/axe/Controller.js#onPlayerBreakBlock', 'plugin/auto-smelt/Controller.js#onPlayerBreakBlock'],
   },
   {
      file: 'world-playerHotbarSelectedSlotChange.js',
      kind: 'afterEvents',
      event: 'playerHotbarSelectedSlotChange',
      stubs: { 'plugin/enchant/Controller.js': { default: true } },
      expect: ['plugin/enchant/Controller.js#onPlayerHotbarSelectedSlotChange'],
   },
   {
      file: 'world-playerInteractWithBlock.js',
      kind: 'beforeEvents',
      event: 'playerInteractWithBlock',
      stubs: {
         'features/border/BorderManager.js': { default: true },
         'plugin/block-interact-guard/Controller.js': { default: true },
      },
      expect: [
         'features/border/BorderManager.js#handlePlayerInteractWithBlock',
         'plugin/block-interact-guard/Controller.js#onPlayerInteractWithBlock',
      ],
   },
   {
      file: 'world-playerInteractWithEntity.js',
      kind: 'beforeEvents',
      event: 'playerInteractWithEntity',
      stubs: {
         'features/leaderboard/LeaderboardManager.js': { named: ['HandlerCancelNPC'] },
         'features/border/BorderManager.js': { default: true },
      },
      expect: [
         'features/leaderboard/LeaderboardManager.js#HandlerCancelNPC',
         'features/border/BorderManager.js#handlePlayerInteractWithEntity',
      ],
   },
   {
      file: 'world-playerLeave.js',
      kind: 'afterEvents',
      event: 'playerLeave',
      stubs: {
         'features/team/TeamManager.js': { named: ['HandlerOnLeave'] },
         'features/match/MatchManager.js': { default: true },
         'plugin/anticheat-cps/Controller.js': { default: true },
         'plugin/auto-smelt/Controller.js': { default: true },
         'plugin/axe/Controller.js': { default: true },
         'plugin/enchant/Controller.js': { default: true },
         'plugin/knockback/Controller.js': { default: true },
         'plugin/tnt-instant/Controller.js': { default: true },
      },
      expect: [
         'features/team/TeamManager.js#HandlerOnLeave',
         'features/match/MatchManager.js#handlePlayerLeave',
         'plugin/anticheat-cps/Controller.js#onPlayerLeave',
         'plugin/auto-smelt/Controller.js#onPlayerLeave',
         'plugin/axe/Controller.js#onPlayerLeave',
         'plugin/enchant/Controller.js#onPlayerLeave',
         'plugin/knockback/Controller.js#onPlayerLeave',
         'plugin/tnt-instant/Controller.js#onPlayerLeave',
      ],
   },
   {
      file: 'world-playerPlaceBlock.js',
      kind: 'beforeEvents',
      event: 'playerPlaceBlock',
      stubs: { 'features/border/BorderManager.js': { default: true } },
      expect: ['features/border/BorderManager.js#handlePlayerPlaceBlock'],
   },
   {
      file: 'world-playerPlaceBlockAfter.js',
      kind: 'afterEvents',
      event: 'playerPlaceBlock',
      stubs: { 'plugin/tnt-instant/Controller.js': { default: true } },
      expect: ['plugin/tnt-instant/Controller.js#onPlayerPlaceBlock'],
   },
   {
      file: 'world-pressurePlatePush.js',
      kind: 'afterEvents',
      event: 'pressurePlatePush',
      stubs: { 'plugin/plate-knockback/Controller.js': { default: true } },
      expect: ['plugin/plate-knockback/Controller.js#onPressurePlatePush'],
   },
   {
      file: 'world-projectileHitEntity.js',
      kind: 'afterEvents',
      event: 'projectileHitEntity',
      stubs: {
         'plugin/fishing-hod/Controller.js': { default: true },
         'plugin/projectile-hit-sounds/Controller.js': { default: true },
      },
      expect: [
         'plugin/fishing-hod/Controller.js#onProjectileHitEntity',
         'plugin/projectile-hit-sounds/Controller.js#onProjectileHitEntity',
      ],
   },
];

for (const testCase of CASES) {
   test('wires ' + testCase.file, async () => {
      __test.reset();
      const calls = await loadEvent(testCase.file, testCase.stubs);

      assert.equal(__test.listeners(testCase.kind, testCase.event), 1, testCase.kind + '.' + testCase.event);

      const event = { marker: testCase.file };
      __test.emit(testCase.kind, testCase.event, event);

      assert.deepEqual(labels(calls), testCase.expect, testCase.file);
      for (const call of calls) {
         assert.equal(call.args.length, 1, call.module + '#' + call.fn + ' must take only the event');
         assert.equal(call.args[0], event, call.module + '#' + call.fn + ' must get the event object');
      }
   });
}

test('wires world-playerSpawn.js with a player', async () => {
   __test.reset();
   const calls = await loadEvent('world-playerSpawn.js', {
      'features/stats/StatsManager.js': { named: ['recordPlayerName', 'recordScoreboardId'] },
      'features/team/TeamManager.js': { named: ['HandlerOnSpawn'] },
      'plugin/anticheat-cps/Controller.js': { default: true },
      'features/match/MatchManager.js': { default: true },
      'features/leaderboard/LeaderboardManager.js': { named: ['refreshLeaderboard'] },
   });

   const player = makePlayer({ id: 'spawn-1' });
   const event = { player, initialSpawn: true };
   __test.emit('afterEvents', 'playerSpawn', event);

   assert.deepEqual(labels(calls), [
      'features/stats/StatsManager.js#recordPlayerName',
      'features/stats/StatsManager.js#recordScoreboardId',
      'features/team/TeamManager.js#HandlerOnSpawn',
      'plugin/anticheat-cps/Controller.js#onPlayerSpawn',
      'features/match/MatchManager.js#handlePlayerSpawn',
      'features/leaderboard/LeaderboardManager.js#refreshLeaderboard',
   ]);

   assert.equal(calls[0].args[0], player, 'recordPlayerName gets the player');
   assert.equal(calls[1].args[0], player, 'recordScoreboardId gets the player');
   for (const call of calls.slice(2, 5)) {
      assert.equal(call.args[0], event, call.fn + ' must get the event object');
   }
   assert.equal(calls[5].args.length, 0, 'refreshLeaderboard takes no argument');
});

test('wires world-playerSpawn.js without a player', async () => {
   __test.reset();
   const calls = await loadEvent('world-playerSpawn.js', {
      'features/stats/StatsManager.js': { named: ['recordPlayerName', 'recordScoreboardId'] },
      'features/team/TeamManager.js': { named: ['HandlerOnSpawn'] },
      'plugin/anticheat-cps/Controller.js': { default: true },
      'features/match/MatchManager.js': { default: true },
      'features/leaderboard/LeaderboardManager.js': { named: ['refreshLeaderboard'] },
   });

   __test.emit('afterEvents', 'playerSpawn', { initialSpawn: false });

   assert.deepEqual(labels(calls), [
      'features/team/TeamManager.js#HandlerOnSpawn',
      'plugin/anticheat-cps/Controller.js#onPlayerSpawn',
      'features/match/MatchManager.js#handlePlayerSpawn',
   ]);
});

test('wires system-startup.js', async () => {
   __test.reset();
   const calls = await loadEvent('system-startup.js', {
      'commands/CustomCommands.js': { named: ['HandlerCustomCommands'] },
      'features/leaderboard/LeaderboardManager.js': { named: ['renderBoard'] },
      'features/team/TeamManager.js': { named: ['HandlerStartupTeam', 'HandlerStartupStats'] },
   });

   const init = { marker: 'startup' };
   __test.emitStartup(init);
   assert.deepEqual(labels(calls), ['commands/CustomCommands.js#HandlerCustomCommands']);
   assert.equal(calls[0].args[0], init, 'HandlerCustomCommands gets the startup init object');

   __test.advanceTicks(1);
   assert.deepEqual(labels(calls), [
      'commands/CustomCommands.js#HandlerCustomCommands',
      'features/leaderboard/LeaderboardManager.js#renderBoard',
      'features/team/TeamManager.js#HandlerStartupTeam',
      'features/team/TeamManager.js#HandlerStartupStats',
   ]);
});

test('wires system-runInterval.js', async (t) => {
   __test.reset();
   const cleanups = [];
   cacheRegistry.register('event-wiring-test', {
      cleanup(tick) {
         cleanups.push(tick);
      },
   });
   t.after(() => cacheRegistry.unregister('event-wiring-test'));

   const calls = await loadEvent('system-runInterval.js', {
      'features/kill/HitTracker.js': { named: ['handlerHit'] },
   });

   __test.advanceTicks(99);
   assert.deepEqual(cleanups, [], 'cache cleanup waits for 100 ticks');
   assert.deepEqual(labels(calls), []);

   __test.advanceTicks(1);
   assert.deepEqual(cleanups, [100], 'cache cleanup runs every 100 ticks');
   assert.deepEqual(labels(calls), [], 'handlerHit waits for 200 ticks');

   __test.advanceTicks(100);
   assert.deepEqual(cleanups, [100, 200]);
   assert.deepEqual(labels(calls), ['features/kill/HitTracker.js#handlerHit']);
});
