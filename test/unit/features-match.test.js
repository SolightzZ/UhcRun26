import test from 'node:test';
import assert from 'node:assert/strict';

import { __test } from './mock/minecraft-server.js';
import { captureConsole, makePlayer } from './support.js';

import { refreshPlayerCaches } from '../../behavior_packs/uhcrun-b/scripts/features/cache/CacheManager.js';
import { playerTeamCache, uhcPlayerIds } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';
import { ctx, ticks } from '../../behavior_packs/uhcrun-b/scripts/features/border/BorderState.js';
import MatchManager, { getLoopTiming, setLoopMetricsEnabled } from '../../behavior_packs/uhcrun-b/scripts/features/match/MatchManager.js';
import MatchTeleport from '../../behavior_packs/uhcrun-b/scripts/features/match/MatchTeleport.js';
import victoryManager from '../../behavior_packs/uhcrun-b/scripts/features/match/MatchVictory.js';

const teamOf = (player) => player.team ?? null;

function teamPlayers() {
   return [
      makePlayer({ id: 'a1', team: 'team1' }),
      makePlayer({ id: 'a2', team: 'team1' }),
      makePlayer({ id: 'b1', team: 'team2' }),
   ];
}

test('victory evaluate reports none, win and draw', () => {
   victoryManager.reset();
   const players = teamPlayers();

   assert.equal(victoryManager.evaluate([], teamOf).outcome, 'draw');

   let result = victoryManager.evaluate(players, teamOf);
   assert.equal(result.outcome, 'none');
   assert.deepEqual(result.eliminated, [], 'the first evaluation has nothing to rank');

   const winnerOnly = [players[0], players[1]];
   result = victoryManager.evaluate(winnerOnly, teamOf);
   assert.equal(result.outcome, 'win');
   assert.equal(result.winTag, 'team1');
   assert.deepEqual(result.eliminated, [{ teamId: 'team2', placement: 2 }]);

   victoryManager.reset();
   victoryManager.evaluate(players, teamOf);
   result = victoryManager.evaluate([makePlayer({ id: 'ghost' })], teamOf);
   assert.equal(result.outcome, 'draw');
   assert.deepEqual(result.eliminated.map((entry) => entry.teamId).sort(), ['team1', 'team2']);
});

test('victory ranks teams that die in the same tick by team id', () => {
   victoryManager.reset();
   const players = [
      makePlayer({ id: 'p1', team: 'team1' }),
      makePlayer({ id: 'p2', team: 'team2' }),
      makePlayer({ id: 'p3', team: 'team3' }),
   ];
   victoryManager.evaluate(players, teamOf);

   const result = victoryManager.evaluate([players[0]], teamOf);
   assert.deepEqual(result.eliminated, [
      { teamId: 'team2', placement: 2 },
      { teamId: 'team3', placement: 3 },
   ]);
});

test('match teleport finds a safe Y and rebuilds a liquid surface', () => {
   MatchTeleport.prepare();
   const commands = [];
   const tops = [];
   const dimension = {
      getTopmostBlock: (loc) => {
         tops.push(loc);
         return { y: 63, typeId: 'minecraft:grass_block' };
      },
      runCommand: (command) => commands.push(command),
   };

   assert.equal(MatchTeleport.teleportManagerGetSafeY(dimension, 10, 20), 64);
   assert.equal(MatchTeleport.teleportManagerGetSafeY(dimension, 10, 20), 64);
   assert.equal(tops.length, 1, 'the Y is cached per column');
   assert.deepEqual(commands, []);

   const water = { getTopmostBlock: () => ({ y: 62, typeId: 'minecraft:water' }), runCommand: (command) => commands.push(command) };
   assert.equal(MatchTeleport.teleportManagerGetSafeY(water, 5, 5), 63);
   assert.deepEqual(commands, ['setblock 5 62 5 glass']);

   const empty = { getTopmostBlock: () => undefined };
   assert.equal(MatchTeleport.teleportManagerGetSafeY(empty, 1, 1), 120, 'no block falls back to the default Y');

   const broken = {
      getTopmostBlock() {
         throw new Error('no chunk');
      },
   };
   assert.equal(MatchTeleport.teleportManagerGetSafeY(broken, 2, 2), 120);
   assert.equal(MatchTeleport.teleportManagerGetSafeY(dimension, NaN, 2), 120);
});

test('match teleport spreads teams on a clamped circle', () => {
   MatchTeleport.prepare();

   const positions = MatchTeleport.teleportManagerGenerateXZ(4, 600);
   assert.equal(positions.length, 4);

   for (const pos of positions) {
      const distance = Math.sqrt(pos.x * pos.x + pos.z * pos.z);
      assert.ok(distance <= 491, 'the spawn radius is clamped to 490');
   }

   const unique = new Set(positions.map((pos) => `${pos.x},${pos.z}`));
   assert.equal(unique.size, 4);
});

test('match teleport builds a team snapshot and retries a failed teleport', () => {
   MatchTeleport.prepare();
   const player = makePlayer({ id: 'tp-1' });
   const gone = makePlayer({ id: 'tp-2', isValid: false });
   uhcPlayerIds.add('tp-1');

   const team = MatchTeleport.createValidTeam(['team1', [player, gone]], { x: 10, z: 20 });
   assert.deepEqual(team, { snapshot: [player], capturedX: 10, capturedZ: 20, teamTag: 'team1' });
   assert.equal(MatchTeleport.createValidTeam(['team1', [gone]], { x: 0, z: 0 }), null);
   assert.equal(MatchTeleport.createValidTeam(['team1', []], { x: 0, z: 0 }), null);
   assert.equal(MatchTeleport.createValidTeam(null, { x: 0, z: 0 }), null);

   const okEntry = MatchTeleport.createMemberQueueEntry(player, { x: 1, y: 2, z: 3 });
   assert.equal(okEntry.retryCount, 0);
   assert.equal(okEntry.maxRetries, 3);

   const landed = [];
   player.teleport = (loc) => landed.push(loc);
   assert.deepEqual(MatchTeleport.teleportPlayer(okEntry, {}), { success: true, shouldRetry: false });
   assert.deepEqual(landed, [{ x: 1, y: 2, z: 3 }]);

   const failing = { ...okEntry, player: makePlayer({ id: 'tp-1', teleport: () => { throw new Error('blocked'); } }) };
   assert.deepEqual(MatchTeleport.teleportPlayer(failing, {}), { success: false, shouldRetry: true });

   const exhausted = { ...failing, retryCount: 3 };
   assert.deepEqual(MatchTeleport.teleportPlayer(exhausted, {}), { success: false, shouldRetry: false });
   __test.advanceTicks(2);

   assert.deepEqual(MatchTeleport.teleportPlayer({ ...okEntry, player: gone }, {}), { success: false, shouldRetry: false });
   uhcPlayerIds.delete('tp-1');
   __test.reset();
});

test('the game loop prints one timing summary per 60 runs', (t) => {
   t.after(() => {
      setLoopMetricsEnabled(true);
      __test.reset();
   });
   __test.reset();
   const console_ = captureConsole(t);

   ctx.isDestroyed = false;
   ctx.isRunning = true;
   ctx.checkInterval = null;
   ctx.uhcTick = 0;
   __test.worldPlayers.push(makePlayer({ id: 'loop-1', hasTag: (tag) => tag === 'uhc' }));
   refreshPlayerCaches();

   MatchManager.gameLoopRun();
   // One window of 60 runs: the loop runs once per `ticks` game ticks.
   __test.advanceTicks(ticks * 60);

   const lines = console_.logs.filter((text) => text.includes('[UHC Loop]'));
   assert.equal(lines.length, 1, 'one summary line per 60 runs');
   assert.match(lines[0], /\[UHC Loop\] last 60 runs: avg [\d.]+ ms, worst [\d.]+ ms, \d+ over 50 ms/);
   assert.equal(
      console_.logs.some((text) => /\[UHC Loop\] tick \d+:/.test(text)),
      false,
      'no line per run, or the log fills during a match',
   );

   const timing = getLoopTiming();
   assert.equal(timing.runs, 0, 'the window resets after each summary');
   assert.equal(timing.slowLimitMs, 50);

   MatchManager.stopGameLoop();
   ctx.isRunning = false;
   uhcPlayerIds.delete('loop-1');
});

test('match manager precomputes the start bar and guards the loop', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   assert.equal(MatchManager.startBars.length, 26);
   assert.ok(MatchManager.startBars[0].includes('Game Start'));
   assert.ok(MatchManager.startBars[0].includes(' 25'));
   assert.ok(MatchManager.startBars[25].includes(' 0'));

   ctx.isDestroyed = false;
   ctx.checkInterval = null;
   MatchManager.stopGameLoop();
   assert.equal(ctx.checkInterval, null);
   assert.equal(ctx.isDestroyed, false, 'no interval means nothing to stop');

   ctx.checkInterval = 123;
   MatchManager.stopGameLoop();
   assert.equal(ctx.checkInterval, null);
   assert.equal(ctx.isDestroyed, true);

   ctx.isDestroyed = false;
   ctx.uhcTick = 100;
   ctx.cacheRetryTick = 0;
   __test.worldPlayers.push(makePlayer({ id: 'mm-1', hasTag: (tag) => tag === 'uhc' }));
   refreshPlayerCaches();
   assert.equal(MatchManager.getUhcPlayersCached().length, 1);

   playerTeamCache.clear();
});
