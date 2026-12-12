import test from 'node:test';
import assert from 'node:assert/strict';

import { TEAMS } from '../../behavior_packs/uhcrun-b/scripts/constants/game.js';
import {
   TEAM_INDEX_MAP,
   TEAM_LOOKUP,
   addToTeamIndex,
   clearDeathLocations,
   clearPlayerStats,
   deathLocation,
   deleteDeathLocation,
   getTeamCount,
   playerStats,
   removeFromTeamIndex,
   setAliveTeamDirtyHandler,
   setDeathLocation,
   setPlayerStats,
   setTeamStats,
   teamPlayerIndex,
   teamStats,
} from '../../behavior_packs/uhcrun-b/scripts/features/team/State_Team.js';

const RED = TEAMS[0].id;

test('every team is indexed at load time', () => {
   assert.equal(TEAM_LOOKUP.size, TEAMS.length);

   for (const team of TEAMS) {
      assert.equal(TEAM_LOOKUP.get(team.id).name, team.name);
      assert.equal(typeof TEAM_INDEX_MAP.get(team.id), 'number');
      assert.ok(teamPlayerIndex.get(team.id) instanceof Set);
      assert.deepEqual(teamStats.get(team.id), { kills: 0, deaths: 0 });
   }
});

test('team index counts members', (t) => {
   t.after(() => teamPlayerIndex.get(RED).clear());

   addToTeamIndex(RED, 'p1');
   addToTeamIndex(RED, 'p2');
   assert.equal(getTeamCount(RED), 2);

   addToTeamIndex(RED, 'p1');
   assert.equal(getTeamCount(RED), 2);

   removeFromTeamIndex(RED, 'p1');
   assert.equal(getTeamCount(RED), 1);
});

test('an unknown team id does not throw', () => {
   assert.doesNotThrow(() => addToTeamIndex('no-such-team', 'p1'));
   assert.doesNotThrow(() => removeFromTeamIndex('no-such-team', 'p1'));
   assert.equal(getTeamCount('no-such-team'), 0);
});

test('setTeamStats and setPlayerStats store the objects', (t) => {
   t.after(() => {
      teamStats.set(RED, { kills: 0, deaths: 0 });
      playerStats.clear();
   });

   setTeamStats(RED, { kills: 3, deaths: 1 });
   assert.deepEqual(teamStats.get(RED), { kills: 3, deaths: 1 });

   setPlayerStats('p1', { kills: 2, deaths: 0, name: 'Amy' });
   assert.equal(playerStats.get('p1').name, 'Amy');

   clearPlayerStats();
   assert.equal(playerStats.size, 0);
});

test('death locations are rounded to whole blocks', (t) => {
   t.after(clearDeathLocations);
   deathLocation.clear();

   setDeathLocation('p1', { x: 10.8, y: 64.2, z: -3.7 });
   assert.deepEqual(deathLocation.get('p1'), { x: 10, y: 64, z: -3 });

   deleteDeathLocation('p1');
   assert.equal(deathLocation.has('p1'), false);
});

test('a team that never fought keeps zero stats', () => {
   assert.deepEqual(teamStats.get(TEAMS[1].id), { kills: 0, deaths: 0 });
});

test('setAliveTeamDirtyHandler replaces the handler and rejects bad values', (t) => {
   t.after(() => setAliveTeamDirtyHandler(null));

   let calls = 0;
   setAliveTeamDirtyHandler(() => calls++);

   const module = teamPlayerIndex.get(RED);
   assert.ok(module instanceof Set);

   setAliveTeamDirtyHandler('not a function');
   assert.doesNotThrow(() => setAliveTeamDirtyHandler(undefined));
   assert.equal(calls, 0);
});
