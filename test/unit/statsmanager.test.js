import test from 'node:test';
import assert from 'node:assert/strict';

import { playerCache } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';
import { pruneEmptyStats } from '../../behavior_packs/uhcrun-b/scripts/features/stats/StatsManager.js';
import { playerStats } from '../../behavior_packs/uhcrun-b/scripts/features/team/State_Team.js';

function resetState() {
   playerStats.clear();
   playerCache.clear();
}

test('pruneEmptyStats removes only offline entries without any stat', (t) => {
   t.after(resetState);
   resetState();

   playerStats.set('offline-empty', { kills: 0, deaths: 0, name: 'Gone' });
   playerStats.set('online-empty', { kills: 0, deaths: 0, name: 'Here' });
   playerStats.set('offline-killer', { kills: 3, deaths: 0, name: 'Killer' });
   playerStats.set('offline-dead', { kills: 0, deaths: 2, name: 'Dead' });

   playerCache.set('online-empty', { id: 'online-empty', isValid: true });

   assert.equal(pruneEmptyStats(), 1);

   assert.equal(playerStats.has('offline-empty'), false, 'offline empty entry is pruned');
   assert.equal(playerStats.has('online-empty'), true, 'online player is kept');
   assert.equal(playerStats.has('offline-killer'), true, 'kills keep the entry');
   assert.equal(playerStats.has('offline-dead'), true, 'deaths keep the entry');
   assert.equal(playerStats.size, 3);
});

test('pruneEmptyStats keeps offline entries that hold games, wins or survivedLast', (t) => {
   t.after(resetState);
   resetState();

   playerStats.set('has-games', { kills: 0, deaths: 0, games: 4, name: 'A' });
   playerStats.set('has-wins', { kills: 0, deaths: 0, wins: 1, name: 'B' });
   playerStats.set('has-survived', { kills: 0, deaths: 0, survivedLast: 2, name: 'C' });

   assert.equal(pruneEmptyStats(), 0);
   assert.equal(playerStats.size, 3);
});

test('pruneEmptyStats changes nothing when every entry has a stat', (t) => {
   t.after(resetState);
   resetState();

   playerStats.set('p1', { kills: 1, deaths: 1, name: 'One' });
   playerStats.set('p2', { kills: 0, deaths: 0, games: 1, name: 'Two' });

   assert.equal(pruneEmptyStats(), 0);
   assert.equal(playerStats.size, 2);
   assert.equal(playerStats.get('p1').kills, 1);
});
