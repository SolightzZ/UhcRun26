import test from 'node:test';
import assert from 'node:assert/strict';

import { ItemStack, __test, world } from './mock/minecraft-server.js';
import { makePlayer } from './support.js';

import { dumpCacheInfo, getPlayerInventoryContainer, purgePlayerCacheOnLeave, refreshPlayerCaches, removePlayerFromAliveRuntimeState } from '../../behavior_packs/uhcrun-b/scripts/features/cache/CacheManager.js';
import { enqueueItemVacuum } from '../../behavior_packs/uhcrun-b/scripts/features/cache/ItemVacuum.js';
import { allPlayersCache, inventoryCache, playerCache, playerTeamCache, uhcPlayerIds, uhcPlayersCache } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';
import { buildDbReport } from '../../behavior_packs/uhcrun-b/scripts/features/stats/DbGauge.js';
import { ensureObjective, refreshScoreboardUI } from '../../behavior_packs/uhcrun-b/scripts/features/stats/ScoreboardManager.js';
import {
   SCORE_NAME_PREFIX,
   mergeLegacyStatNames,
   mergeLegacyStatScores,
   pruneEmptyStats,
   resetAllStats,
   resolveParticipantName,
   scheduleSaveStats,
   scoreboardName,
   serializeStatsPayload,
   setStatScore,
   stripScoreNamePrefix,
} from '../../behavior_packs/uhcrun-b/scripts/features/stats/StatsManager.js';
import {
   addToTeamIndex,
   clearDeathLocations,
   deathLocation,
   getTeamCount,
   playerStats,
   removeFromTeamIndex,
   setDeathLocation,
   teamPlayerIndex,
   teamStats,
} from '../../behavior_packs/uhcrun-b/scripts/features/team/State_Team.js';
import { AdminTeleport, getOtherUhcPlayers, playerTeleport, teleportGetAllPlayers, teleportToSpawn } from '../../behavior_packs/uhcrun-b/scripts/features/team/TeleportManager.js';

function resetAll() {
   playerCache.clear();
   playerTeamCache.clear();
   inventoryCache.clear();
   playerStats.clear();
   deathLocation.clear();
   uhcPlayerIds.clear();
   for (const set of teamPlayerIndex.values()) set.clear();
   __test.reset();
}

test('stats scoreboard names keep the prefix and resolve back', () => {
   assert.equal(scoreboardName('Alex'), 'uhc: Alex');
   assert.equal(stripScoreNamePrefix('uhc: Alex'), 'Alex');
   assert.equal(stripScoreNamePrefix('Alex'), 'Alex');
   assert.equal(stripScoreNamePrefix(undefined), undefined);

   assert.equal(resolveParticipantName({ displayName: 'uhc: Alex' }), 'Alex');
   assert.equal(resolveParticipantName({ displayName: 'Steve' }), 'Steve');
   assert.equal(resolveParticipantName({ displayName: '12345' }), '12345');
   assert.equal(resolveParticipantName(null), null);

   const uuid = '11111111-2222-3333-4444-555555555555';
   playerStats.set(uuid, { kills: 0, deaths: 0, name: 'FromStats' });
   assert.equal(resolveParticipantName({ displayName: uuid }), 'FromStats');
   assert.equal(resolveParticipantName({ displayName: '99999999-9999-9999-9999-999999999999' }), null);
   playerStats.clear();

   assert.equal(
      resolveParticipantName({
         displayName: uuid,
         getEntity: () => ({ name: 'EntityName' }),
      }),
      'EntityName',
      'the entity name wins when the stats entry is missing',
   );
});

test('an entry written under an old identity is merged into the prefixed name', () => {
   const objective = world.scoreboard.addObjective('uhc_merge_probe', 'Probe');
   const identity = { id: 7, displayName: 'Steve' };
   objective.setScore(identity, 12);
   objective.setScore('uhc: Steve', 3);

   mergeLegacyStatNames(objective);

   assert.equal(objective.getParticipants().length, 1, 'the old identity entry is removed');
   assert.equal(objective.getScore('uhc: Steve'), 15, 'the two scores are added');

   setStatScore(objective, 'Steve', 5);
   assert.equal(objective.getParticipants().length, 1, 'a later write does not add a second entry');
   assert.equal(objective.getScore('uhc: Steve'), 5);

   world.scoreboard.removeObjective('uhc_merge_probe');
});

test('the startup merge moves old entries into the prefixed names', (t) => {
   t.after(() => world.scoreboard.removeObjective('uhc_deaths'));
   resetAllStats();

   const objective = world.scoreboard.addObjective('uhc_deaths', 'Deaths');
   const identity = { id: 9, displayName: 'Alex' };
   objective.setScore(identity, 2);

   mergeLegacyStatScores();

   assert.equal(objective.getScore('uhc: Alex'), 2, 'the old score came across');
   assert.equal(objective.getParticipants().length, 1, 'the old identity entry is gone');
});

test('stats payload is versioned for players and flat for teams', () => {
   const players = new Map([['a', { name: 'A', kills: 1 }]]);
   const teams = new Map([['team1', { kills: 2, deaths: 3 }]]);

   assert.deepEqual(JSON.parse(serializeStatsPayload(players, true)), { v: 1, players: { a: { name: 'A', kills: 1 } } });
   assert.deepEqual(JSON.parse(serializeStatsPayload(teams, false)), { team1: { kills: 2, deaths: 3 } });
});

test('stats save waits for the debounce and reset wipes every store', (t) => {
   t.after(resetAll);
   resetAll();

   for (const id of ['team1', 'team2']) teamStats.set(id, { kills: 0, deaths: 0 });
   playerStats.set('p1', { kills: 4, deaths: 1, name: 'Alex' });
   playerStats.set('ghost', { kills: 0, deaths: 0, name: 'Ghost' });
   scheduleSaveStats();
   assert.equal(__test.pendingTimers, 1);

   __test.advanceTicks(600);
   assert.equal(typeof world.getDynamicProperty('uhc_playerStats'), 'string');
   assert.equal(typeof world.getDynamicProperty('uhc_teamStats'), 'string');
   assert.equal(playerStats.has('ghost'), false, 'an empty offline entry is pruned before the save');
   assert.equal(world.getDynamicProperty('uhc_playerStats').includes('Ghost'), false, 'the pruned entry is not written');

   const objective = world.scoreboard.addObjective('uhc_kills', 'Kills');
   objective.setScore('uhc: Alex', 4);

   resetAllStats();
   assert.equal(world.getDynamicProperty('uhc_playerStats'), undefined);
   assert.equal(world.getDynamicProperty('uhc_teamStats'), undefined);
   assert.equal(playerStats.size, 0);
   assert.equal(objective.getParticipants().length, 0);
   assert.deepEqual(teamStats.get('team1'), { kills: 0, deaths: 0 });
});

test('prune drops only empty offline entries', (t) => {
   t.after(resetAll);
   resetAll();

   playerStats.set('online', { kills: 0, deaths: 0, name: 'Online' });
   playerStats.set('empty', { kills: 0, deaths: 0, name: 'Empty' });
   playerStats.set('used', { kills: 2, deaths: 0, name: 'Used' });
   playerStats.set('games', { kills: 0, deaths: 0, games: 2, name: 'Games' });
   playerCache.set('online', makePlayer({ id: 'online' }));

   assert.equal(pruneEmptyStats(), 1);
   assert.equal(playerStats.has('empty'), false);
   assert.equal(playerStats.has('online'), true);
   assert.equal(playerStats.has('used'), true);
   assert.equal(playerStats.has('games'), true);
});

test('db report shows the stored and in-memory sizes', (t) => {
   t.after(resetAll);
   resetAll();

   playerStats.set('p1', { kills: 3, deaths: 1, name: 'Alex' });
   world.setDynamicProperty('uhc_playerStats', serializeStatsPayload(playerStats, true));
   scheduleSaveStats();

   const lines = buildDbReport();
   assert.ok(lines[0].includes('[DB] gauge @ tick'));
   assert.ok(lines.some((line) => line.includes('uhc_playerStats stored=') && line.includes('dirty=true')));
   assert.ok(lines.some((line) => line.includes('uhc_teamStats')));
   assert.ok(lines.some((line) => line.includes('uhc_ranks')));
   assert.ok(lines.some((line) => line.includes('scoreboard uhc_kills participants=')));
   assert.ok(lines.some((line) => line.includes('uhcrun:team online=')));
});

test('scoreboard manager creates objectives and throttles the refresh', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const created = ensureObjective('uhc_test', 'Test');
   assert.ok(created);
   assert.equal(ensureObjective('uhc_test', 'Test'), created, 'an existing objective is reused');

   refreshScoreboardUI();
   refreshScoreboardUI();
   assert.equal(__test.pendingTimers, 1, 'a second refresh inside the window does nothing');

   __test.advanceTicks(2);
   assert.ok(world.scoreboard.getObjective('uhc_teamkills'));
   assert.ok(world.scoreboard.getObjective('uhc_kills'));
   assert.ok(world.scoreboard.getObjectiveAtDisplaySlot('sidebar'));
});

test('state team keeps the team index and death locations', (t) => {
   t.after(resetAll);
   resetAll();

   addToTeamIndex('team1', 'p1');
   addToTeamIndex('team1', 'p2');
   assert.equal(getTeamCount('team1'), 2);
   removeFromTeamIndex('team1', 'p1');
   assert.equal(getTeamCount('team1'), 1);
   assert.equal(getTeamCount('missing'), 0);

   setDeathLocation('p1', { x: 1.7, y: -64.4, z: 3.2 });
   assert.deepEqual(deathLocation.get('p1'), { x: 1, y: -64, z: 3 });
   clearDeathLocations();
   assert.equal(deathLocation.size, 0);
});

test('cache refresh indexes online players and purge keeps their stats', (t) => {
   t.after(resetAll);
   resetAll();

   const uhc = makePlayer({ id: 'c1', name: 'Alex', hasTag: (tag) => tag === 'uhc' });
   const other = makePlayer({ id: 'c2', name: 'Bob' });
   playerTeamCache.set('c1', 'team1');
   __test.worldPlayers.push(uhc, other);
   refreshPlayerCaches();

   assert.equal(playerCache.size, 2);
   assert.equal(uhcPlayerIds.has('c1'), true);
   assert.equal(uhcPlayerIds.has('c2'), false);
   assert.equal(getTeamCount('team1'), 1);

   playerStats.set('c1', { kills: 1, deaths: 0, name: 'Alex' });
   purgePlayerCacheOnLeave('c1');
   assert.equal(playerCache.has('c1'), false);
   assert.equal(playerTeamCache.has('c1'), false);
   assert.equal(uhcPlayerIds.has('c1'), false);
   assert.equal(playerStats.has('c1'), true, 'stats survive a leave');

   const gone = makePlayer({ id: 'c3', hasTag: (tag) => tag === 'uhc' });
   __test.worldPlayers.length = 0;
   __test.worldPlayers.push(gone);
   refreshPlayerCaches();
   removePlayerFromAliveRuntimeState('c3', 'team2');
   assert.equal(uhcPlayerIds.has('c3'), false);

   const container = { size: 1, getItem: () => undefined };
   const p = makePlayer({ id: 'inv-1', getComponent: (id) => (id === 'minecraft:inventory' ? { container } : undefined) });
   assert.equal(getPlayerInventoryContainer(p), container);
   assert.equal(getPlayerInventoryContainer(p), container, 'the container is cached');
   assert.equal(getPlayerInventoryContainer(makePlayer({ id: 'inv-2', isValid: false })), null);
});

test('a repeated cache refresh keeps the newest player wrappers', (t) => {
   t.after(resetAll);
   resetAll();

   const first = makePlayer({ id: 'r1', name: 'Alex', hasTag: (tag) => tag === 'uhc' });
   __test.worldPlayers.push(first);
   refreshPlayerCaches();
   assert.equal(playerCache.get('r1'), first);

   const second = makePlayer({ id: 'r1', name: 'Alex', hasTag: (tag) => tag === 'uhc' });
   __test.worldPlayers.length = 0;
   __test.worldPlayers.push(second);
   refreshPlayerCaches();

   assert.equal(playerCache.get('r1'), second, 'the wrapper is replaced');
   assert.equal(allPlayersCache[0], second);
   assert.equal(uhcPlayersCache.length, 1);
   assert.equal(uhcPlayersCache[0], second);
});

test('a changed uhc tag rebuilds the player index', (t) => {
   t.after(resetAll);
   resetAll();

   let isUhc = true;
   const player = makePlayer({ id: 'tg1', hasTag: (tag) => tag === 'uhc' && isUhc });
   __test.worldPlayers.push(player);
   refreshPlayerCaches();
   assert.equal(uhcPlayerIds.has('tg1'), true);

   isUhc = false;
   refreshPlayerCaches();
   assert.equal(uhcPlayerIds.has('tg1'), false, 'the tag change is seen');
   assert.equal(uhcPlayersCache.length, 0);
});

test('cache dump sends the sizes after a tick', (t) => {
   t.after(resetAll);
   resetAll();

   const player = makePlayer({ id: 'dump-1' });
   const messages = [];
   player.sendMessage = (text) => messages.push(text);

   dumpCacheInfo(player);
   __test.advanceTicks(2);
   assert.equal(messages.length, 1);
   assert.ok(messages[0].includes('allPlayersCache'));
   assert.ok(messages[0].includes('playerStats'));

   dumpCacheInfo(makePlayer({ id: 'bad', isValid: false }));
   assert.equal(messages.length, 1, 'an invalid player gets nothing');
});

test('item vacuum runs jobs one at a time', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const order = [];
   enqueueItemVacuum(() => order.push('first'));
   enqueueItemVacuum(() => order.push('second'));
   assert.deepEqual(order, []);

   __test.advanceTicks(3);
   assert.deepEqual(order, ['first']);

   __test.advanceTicks(3);
   assert.deepEqual(order, ['first', 'second']);
});

test('teleport helpers pick the other players and land behind the target', (t) => {
   t.after(resetAll);
   resetAll();

   const source = makePlayer({ id: 'source-1', name: 'Alex' });
   const target = makePlayer({ id: 'target-1', name: 'Steve', location: { x: 10, y: 70, z: 10 }, getRotation: () => ({ x: 0, y: 0 }) });
   __test.worldPlayers.push(source, target);
   refreshPlayerCaches();

   assert.deepEqual(getOtherUhcPlayers('source-1'), [], 'no uhc tag means no uhc players');
   assert.equal(teleportGetAllPlayers(source).length, 1);
   assert.equal(teleportGetAllPlayers(target)[0], source);

   const landed = [];
   source.teleport = (loc, options) => landed.push({ loc, options });

   playerTeleport(source, target);
   assert.equal(landed.length, 1);
   assert.deepEqual(landed[0].loc, { x: 10, y: 70, z: 5 });

   AdminTeleport(source, target);
   assert.equal(landed.length, 2);
   __test.advanceTicks(2);

   playerTeleport(source, makePlayer({ id: 'offline', isValid: false }));
   __test.advanceTicks(2);

   teleportToSpawn(source);
   assert.equal(landed.length, 3);
   __test.advanceTicks(6);
});
