import test from 'node:test';
import assert from 'node:assert/strict';

import {
   HIT_TIMEOUT_TICKS,
   MULTI_TIMEOUT_TICKS,
   countdownRunning,
   firstBloodDone,
   isGameRunning,
   kdHistoryObj,
   setCountdownRunning,
   setFirstBloodDone,
   setGameRunningState,
   setKdHistoryObj,
   setStatsDirty,
   setStatsSaveTask,
   setTeamKillObj,
   setUhcDeathsObj,
   setUhcKillsObj,
   statsDirty,
   statsSaveTask,
   teamKillObj,
   uhcDeathsObj,
   uhcKillsObj,
} from '../../behavior_packs/uhcrun-b/scripts/features/match/State_Game.js';

test('timeout constants match the documented seconds', () => {
   assert.equal(HIT_TIMEOUT_TICKS, 160);
   assert.equal(MULTI_TIMEOUT_TICKS, 320);
});

test('setGameRunningState drives isGameRunning', (t) => {
   t.after(() => setGameRunningState(false));

   setGameRunningState(true);
   assert.equal(isGameRunning, true);
   setGameRunningState(false);
   assert.equal(isGameRunning, false);
});

test('scoreboard setters store the objective objects', (t) => {
   t.after(() => {
      setKdHistoryObj(null);
      setTeamKillObj(null);
      setUhcKillsObj(null);
      setUhcDeathsObj(null);
   });

   setKdHistoryObj('kd');
   setTeamKillObj('team');
   setUhcKillsObj('kills');
   setUhcDeathsObj('deaths');

   assert.equal(kdHistoryObj, 'kd');
   assert.equal(teamKillObj, 'team');
   assert.equal(uhcKillsObj, 'kills');
   assert.equal(uhcDeathsObj, 'deaths');
});

test('stats flags follow their setters', (t) => {
   t.after(() => {
      setStatsDirty(false);
      setStatsSaveTask(null);
      setFirstBloodDone(false);
      setCountdownRunning(false);
   });

   setStatsDirty(true);
   assert.equal(statsDirty, true);

   setStatsSaveTask(99);
   assert.equal(statsSaveTask, 99);

   setFirstBloodDone(true);
   assert.equal(firstBloodDone, true);

   setCountdownRunning(true);
   assert.equal(countdownRunning, true);

   setStatsDirty(false);
   assert.equal(statsDirty, false);
});
