import test from 'node:test';
import assert from 'node:assert/strict';

import { __test, world } from './mock/minecraft-server.js';

import { MAX_PLAYERS, generateStatsHash, getRankColor, lbCache, resetCache } from '../../behavior_packs/uhcrun-b/scripts/constants/leaderboard.js';
import { getDeathsText, getPlayerText } from '../../behavior_packs/uhcrun-b/scripts/features/leaderboard/LeaderboardFormat.js';
import { getAllPlayersSorted, getRankSnapshot, getTeamsSorted, recordGamesPlayed, recordPlacement, recordSurvivedLast, recordWin } from '../../behavior_packs/uhcrun-b/scripts/features/rank/RankData.js';
import { calcKD, calcPlacementPoints, getRankTier } from '../../behavior_packs/uhcrun-b/scripts/features/rank/RankTiers.js';

function statsMap(rows) {
   return new Map(rows.map((row) => [row.name, { kills: 0, deaths: 0, teamId: null, teamLabel: null, ...row }]));
}

test('rank tiers follow the kd thresholds and placement points', () => {
   assert.equal(calcKD(10, 2), 5);
   assert.equal(calcKD(7, 0), 7, 'no deaths means every kill counts');

   assert.equal(getRankTier(9, 0).name, 'Unranked', 'no games means unranked');
   assert.equal(getRankTier(0.5, 1).name, 'Bronze');
   assert.equal(getRankTier(1, 1).name, 'Silver');
   assert.equal(getRankTier(2, 1).name, 'Gold');
   assert.equal(getRankTier(3.5, 1).name, 'Diamond');
   assert.equal(getRankTier(4, 1).name, 'Master');

   assert.deepEqual([1, 2, 3, 4, 5, 99].map(calcPlacementPoints), [5, 4, 3, 2, 1, 1]);
   assert.equal(getRankColor(0), '§6');
   assert.equal(getRankColor(3), '§f');
   assert.equal(getRankColor(9), '§f', 'out of range falls back to the last colour');
});

test('player leaderboard sorts by kills and keeps ties by name', (t) => {
   t.after(resetCache);
   resetCache();

   const stats = statsMap([
      { name: 'Zed', kills: 5 },
      { name: 'Amy', kills: 5 },
      { name: 'Bob', kills: 1, deaths: 2 },
      { name: 'Idle', kills: 0, deaths: 0 },
   ]);

   const text = getPlayerText(stats);
   assert.ok(text.includes(`Top ${MAX_PLAYERS} Players (Kills)`));
   assert.ok(text.indexOf('#1 §aAmy') < text.indexOf('#2 §aZed'), 'ties sort by name');
   assert.ok(text.includes('Idle') === false, 'players with no kills or deaths are filtered out');
   assert.equal(getPlayerText(stats), text, 'the same stats reuse the cached text');

   const hash = generateStatsHash(stats);
   assert.equal(getPlayerText(statsMap([{ name: 'Solo', kills: 3 }]), hash), text, 'an unchanged hash keeps the cache');

   resetCache();
   const changed = getPlayerText(statsMap([{ name: 'Solo', kills: 3 }]));
   assert.ok(changed.includes('Solo'));
});

test('player leaderboard handles an empty table', (t) => {
   t.after(resetCache);
   resetCache();
   const text = getPlayerText(new Map());
   assert.ok(text.includes('None (0)'));

   resetCache();
   const deaths = getDeathsText(new Map());
   assert.ok(deaths.includes('Top 10 Deaths'));
   assert.ok(deaths.includes('None (0)'));
});

test('death leaderboard only lists players with deaths', (t) => {
   t.after(resetCache);
   resetCache();

   const text = getDeathsText(
      statsMap([
         { name: 'A', kills: 4, deaths: 1, teamLabel: '§cRed' },
         { name: 'B', kills: 0, deaths: 3 },
         { name: 'C', kills: 2, deaths: 0 },
      ]),
   );

   assert.ok(text.indexOf('#1 §aB') < text.indexOf('#2 §aA'));
   assert.ok(text.includes('[§cRed§8]'), 'the team label is shown');
   assert.ok(text.includes('§43 Deaths'));
   assert.ok(!text.includes('#3'), 'players with zero deaths are left out');
});

test('rank data merges matches, games and placements into dynamic properties', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   assert.equal(getRankSnapshot().players, 0);
   assert.equal(getRankSnapshot().storedBytes, 0);

   recordPlacement('team1', 1);
   recordPlacement('team1', 3);
   recordPlacement('', 1);
   recordPlacement('team2', 0);

   const teams = getTeamsSorted();
   assert.equal(teams.length, 1, 'a placement of zero creates nothing');
   assert.equal(teams[0].id, 'team1');
   assert.equal(teams[0].points, 5 + 3);
   assert.deepEqual(teams[0].placements, { 1: 1, 3: 1 });

   recordWin('team1', ['Alex']);
   recordGamesPlayed(['Alex', 'Alex']);
   recordSurvivedLast('Steve');
   recordSurvivedLast('');

   const players = getAllPlayersSorted();
   assert.equal(players.length, 2);
   const alex = players.find((p) => p.name === 'Alex');
   assert.equal(alex.wins, 1);
   assert.equal(alex.games, 2);
   assert.equal(alex.kd, 0);
   const steve = players.find((p) => p.name === 'Steve');
   assert.equal(steve.survivedLast, 1);

   const snapshot = getRankSnapshot();
   assert.equal(snapshot.players, 2);
   assert.equal(snapshot.version, 0, 'nothing is on disk before the first save');
   assert.equal(snapshot.dirty, true);

   __test.advanceTicks(600);
   const raw = world.getDynamicProperty('uhc_ranks');
   assert.equal(typeof raw, 'string', 'the debounced save writes the blob');
   assert.equal(JSON.parse(raw).v, 1);
   assert.equal(getRankSnapshot().version, 1);
});
