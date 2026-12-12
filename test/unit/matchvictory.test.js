import test from 'node:test';
import assert from 'node:assert/strict';

import victoryManager from '../../behavior_packs/uhcrun-b/scripts/features/match/MatchVictory.js';

const teamOf = (teams) => (player) => teams[player.id] ?? null;

function players(...ids) {
   return ids.map((id) => ({ id }));
}

test('a single surviving team wins and placements stay inside the field', (t) => {
   t.after(() => victoryManager.reset());
   victoryManager.reset();

   const teams = { a: 'team1', b: 'team2', c: 'team3' };
   const getTeam = teamOf(teams);

   const running = victoryManager.evaluate(players('a', 'b', 'c'), getTeam);
   assert.equal(running.outcome, 'none');
   assert.deepEqual(running.eliminated, []);

   const win = victoryManager.evaluate(players('a'), getTeam);
   assert.equal(win.outcome, 'win');
   assert.equal(win.winTag, 'team1');
});

test('teams lost in the same tick get different placements', (t) => {
   t.after(() => victoryManager.reset());
   victoryManager.reset();

   const teams = { a: 'team1', b: 'team2', c: 'team3', d: 'team4' };
   const getTeam = teamOf(teams);

   victoryManager.evaluate(players('a', 'b', 'c', 'd'), getTeam);
   const result = victoryManager.evaluate(players('a'), getTeam);

   assert.equal(result.outcome, 'win');
   const placements = result.eliminated.map((entry) => entry.placement).sort((x, y) => x - y);
   assert.deepEqual(placements, [2, 3, 4], 'one placement per eliminated team');
   assert.equal(new Set(placements).size, placements.length, 'placements are unique');

   const teamIds = result.eliminated.map((entry) => entry.teamId).sort();
   assert.deepEqual(teamIds, ['team2', 'team3', 'team4']);
});

test('an empty player list is a draw', (t) => {
   t.after(() => victoryManager.reset());
   victoryManager.reset();

   const result = victoryManager.evaluate([], () => null);
   assert.equal(result.outcome, 'draw');
   assert.equal(result.winTag, null);
});
