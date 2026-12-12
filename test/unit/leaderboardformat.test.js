import test from 'node:test';
import assert from 'node:assert/strict';

import { MAX_PLAYERS, resetCache } from '../../behavior_packs/uhcrun-b/scripts/constants/leaderboard.js';
import {
   buildTeamText,
   getDeathsText,
   getPlayerText,
} from '../../behavior_packs/uhcrun-b/scripts/features/leaderboard/LeaderboardFormat.js';

function statsMap(entries) {
   const map = new Map();
   for (const [name, kills, deaths] of entries) map.set(name, { kills, deaths });
   return map;
}

function countLines(text) {
   return (text.match(/#\d+ /g) ?? []).length;
}

test('buildTeamText shows an empty list', () => {
   const text = buildTeamText([]);
   assert.match(text, /None \(0\)/);
});

test('buildTeamText numbers the teams and shows the member count', () => {
   const text = buildTeamText([
      { name: 'Alpha', kills: 5, members: 3 },
      { name: 'Beta', kills: 2 },
   ]);

   assert.match(text, /#1 Alpha §f: §c5 Kills §7\(3 Players\)/);
   assert.match(text, /#2 Beta §f: §c2 Kills §7\(0 Players\)/);
   assert.equal(countLines(text), 2);
});

test('getPlayerText sorts by kills then name and caches the result', (t) => {
   t.after(resetCache);
   resetCache();

   const map = statsMap([
      ['Zed', 3, 1],
      ['Amy', 3, 0],
      ['Bob', 1, 2],
   ]);

   const first = getPlayerText(map);
   assert.match(first, /#1 §aAmy/);
   assert.match(first, /#2 §aZed/);
   assert.match(first, /#3 §aBob/);

   const second = getPlayerText(map);
   assert.equal(second, first);

   map.set('New', { kills: 9, deaths: 0 });
   const third = getPlayerText(map);
   assert.notEqual(third, first);
   assert.match(third, /#1 §aNew/);
});

test('getPlayerText uses the passed hash and shows the empty state', (t) => {
   t.after(resetCache);
   resetCache();

   const text = getPlayerText(new Map(), 'empty-hash');
   assert.match(text, /None \(0\)/);
});

test('getPlayerText keeps at most MAX_PLAYERS rows', (t) => {
   t.after(resetCache);
   resetCache();

   const entries = [];
   for (let i = 0; i < MAX_PLAYERS + 5; i++) entries.push(['Player' + i, i, 0]);

   const text = getPlayerText(statsMap(entries));
   assert.equal(countLines(text), MAX_PLAYERS);
});

test('getPlayerText skips players with no kills and no deaths', (t) => {
   t.after(resetCache);
   resetCache();

   const text = getPlayerText(statsMap([
      ['Idle', 0, 0],
      ['Killer', 2, 0],
   ]));

   assert.equal(countLines(text), 1);
   assert.match(text, /Killer/);
   assert.doesNotMatch(text, /Idle/);
});

test('getPlayerText adds the team label when present', (t) => {
   t.after(resetCache);
   resetCache();

   const map = new Map([['Amy', { kills: 1, deaths: 0, teamLabel: 'RED' }]]);
   const text = getPlayerText(map);

   assert.match(text, /Amy §8\[RED§8\]/);
});

test('getDeathsText ranks by deaths and ignores players with none', (t) => {
   t.after(resetCache);
   resetCache();

   const text = getDeathsText(statsMap([
      ['Calm', 5, 0],
      ['Risky', 1, 4],
      ['Mid', 2, 2],
   ]));

   assert.equal(countLines(text), 2);
   assert.match(text, /#1 §aRisky/);
   assert.match(text, /#2 §aMid/);
   assert.doesNotMatch(text, /Calm/);
});

test('getDeathsText shows the empty state', (t) => {
   t.after(resetCache);
   resetCache();

   assert.match(getDeathsText(new Map()), /None \(0\)/);
});
