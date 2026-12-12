import test from 'node:test';
import assert from 'node:assert/strict';

import { __test } from './mock/minecraft-server.js';
import { captureConsole, makePlayer } from './support.js';

// Register the real spawn/leave handlers, like main.js does.
import '../../behavior_packs/uhcrun-b/scripts/events/system-startup.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-playerSpawn.js';
import '../../behavior_packs/uhcrun-b/scripts/events/world-playerLeave.js';

import { allPlayersCache, inventoryCache, playerCache, playerTeamCache, uhcPlayerIds, uhcPlayersCache } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';
import { setGameRunningState } from '../../behavior_packs/uhcrun-b/scripts/features/match/State_Game.js';
import { playerStats, teamPlayerIndex } from '../../behavior_packs/uhcrun-b/scripts/features/team/State_Team.js';

const TEAM_KEY = 'uhcrun:team';

// Startup jobs hydrate the stats map; spawn handling depends on that.
__test.advanceTicks(1);

function resetLifecycle() {
   playerCache.clear();
   inventoryCache.clear();
   playerTeamCache.clear();
   uhcPlayerIds.clear();
   uhcPlayersCache.length = 0;
   allPlayersCache.length = 0;
   playerStats.clear();
   teamPlayerIndex.forEach((members) => members.clear());
   setGameRunningState(false);
}

function makeJoiner(id, options = {}) {
   const modes = [];
   const dynamicProperties = { [TEAM_KEY]: options.teamId };

   const player = makePlayer({
      id,
      name: options.name ?? 'Player_' + id,
      hasTag: (tag) => (options.tags ?? []).includes(tag),
      getDynamicProperty: (key) => dynamicProperties[key],
      setDynamicProperty: (key, value) => {
         dynamicProperties[key] = value;
      },
      setGameMode: (mode) => modes.push(mode),
      inputPermissions: { setPermissionCategory() {} },
   });

   player.modes = modes;
   player.dynamicProperties = dynamicProperties;
   return player;
}

function join(player, initialSpawn = true) {
   __test.emit('afterEvents', 'playerSpawn', { player, initialSpawn });
}

function leave(player) {
   __test.emit('afterEvents', 'playerLeave', { playerId: player.id, playerName: player.name });
}

function countInArray(list, id) {
   let count = 0;
   for (let i = 0; i < list.length; i++) {
      if (list[i]?.id === id) count++;
   }
   return count;
}

test('join before the match adds the player to the caches', (t) => {
   t.after(resetLifecycle);
   resetLifecycle();

   const player = makeJoiner('p1');
   join(player);

   assert.equal(playerCache.get('p1'), player);
   assert.equal(countInArray(allPlayersCache, 'p1'), 1);
   assert.equal(playerStats.get('p1')?.name, 'Player_p1');
   assert.equal(uhcPlayerIds.has('p1'), false, 'a pre-match join is not a UHC player yet');
   assert.equal(playerTeamCache.has('p1'), false, 'no team was saved');
   assert.ok(player.modes.includes('adventure'), 'pre-match join goes to the spawn in adventure');
});

test('join before the match restores the saved team', (t) => {
   t.after(resetLifecycle);
   resetLifecycle();

   const player = makeJoiner('p2', { teamId: 'team1' });
   join(player);

   assert.equal(playerTeamCache.get('p2'), 'team1');
   assert.equal(teamPlayerIndex.get('team1').has('p2'), true);
   assert.equal(playerStats.get('p2')?.teamId, 'team1');
   assert.equal(player.dynamicProperties[TEAM_KEY], 'team1', 'the saved team property is kept');
});

test('join during the match without the uhc tag becomes a spectator', (t) => {
   t.after(resetLifecycle);
   resetLifecycle();
   setGameRunningState(true);

   const player = makeJoiner('p3', { teamId: 'team2' });
   join(player);

   assert.ok(player.modes.includes('spectator'));
   assert.equal(uhcPlayerIds.has('p3'), false);
});

test('join during the match with the uhc tag stays a player', (t) => {
   t.after(resetLifecycle);
   resetLifecycle();
   setGameRunningState(true);

   const player = makeJoiner('p4', { tags: ['uhc'], teamId: 'team2' });
   join(player);

   assert.equal(uhcPlayerIds.has('p4'), true);
   assert.equal(player.modes.includes('spectator'), false);
   assert.equal(playerTeamCache.get('p4'), 'team2');
});

test('leave removes runtime state but keeps the stats', (t) => {
   t.after(resetLifecycle);
   resetLifecycle();

   const player = makeJoiner('p5', { teamId: 'team3' });
   join(player);
   playerStats.get('p5').kills = 2;

   leave(player);

   assert.equal(playerCache.has('p5'), false);
   assert.equal(countInArray(allPlayersCache, 'p5'), 0);
   assert.equal(playerTeamCache.has('p5'), false);
   assert.equal(uhcPlayerIds.has('p5'), false);
   assert.equal(teamPlayerIndex.get('team3').has('p5'), false);
   assert.equal(playerStats.get('p5')?.kills, 2, 'stats survive leaving');
});

test('rejoin after leave keeps the stats and the team, without duplicates', (t) => {
   t.after(resetLifecycle);
   resetLifecycle();

   const first = makeJoiner('p6', { teamId: 'team4' });
   join(first);
   playerStats.get('p6').kills = 3;

   leave(first);

   const again = makeJoiner('p6', { teamId: 'team4' });
   join(again);

   assert.equal(playerStats.get('p6')?.kills, 3, 'stats survive the rejoin');
   assert.equal(countInArray(allPlayersCache, 'p6'), 1, 'no duplicate cache entry');
   assert.equal(countInArray(uhcPlayersCache, 'p6'), 0);
   assert.equal(playerTeamCache.get('p6'), 'team4', 'the saved team is restored');
   assert.equal(teamPlayerIndex.get('team4').has('p6'), true);
});

test('a leave event for a player that never joined is harmless', (t) => {
   t.after(resetLifecycle);
   resetLifecycle();

   const { errors } = captureConsole(t);
   leave(makeJoiner('ghost'));
   assert.deepEqual(errors, []);
});

test('a duplicate leave event is harmless', (t) => {
   t.after(resetLifecycle);
   resetLifecycle();

   const player = makeJoiner('p7');
   join(player);

   const { errors } = captureConsole(t);
   leave(player);
   leave(player);

   assert.deepEqual(errors, []);
   assert.equal(playerCache.has('p7'), false);
});
