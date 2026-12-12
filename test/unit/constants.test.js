import test from 'node:test';
import assert from 'node:assert/strict';

import {
   CONFIG,
   DP_SIZE_LIMIT,
   GLOBAL_BORDER_LIMIT,
   MENU_MSG,
   PLACE_BLOCK_LOCK_RADIUS,
   PVP_DELAY,
   PVP_TICK_BASE,
   REVIVE_MSG,
   SPAWN_CONFIG,
   TEAMS,
   TICKING_AREAS,
} from '../../behavior_packs/uhcrun-b/scripts/constants/game.js';
import {
   MAX_PLAYERS,
   MAX_TEAMS,
   NPCS,
   NPC_QUERY_OPTIONS,
   UI,
   generateStatsHash,
   getRankColor,
   lbCache,
   resetCache,
} from '../../behavior_packs/uhcrun-b/scripts/constants/leaderboard.js';

test('game config holds the documented values', () => {
   assert.equal(CONFIG.adminTag, 'admin');
   assert.equal(CONFIG.uhcTag, 'uhc');
   assert.equal(CONFIG.key, 'uhcrun:team');
   assert.equal(CONFIG.maxTotalPlayers, 54);

   assert.equal(DP_SIZE_LIMIT, 900000);
   assert.equal(GLOBAL_BORDER_LIMIT, 500);
   assert.equal(PLACE_BLOCK_LOCK_RADIUS, 16);
   assert.equal(PVP_TICK_BASE, 700);
   assert.equal(PVP_DELAY, 20);
});

test('the config objects are frozen', () => {
   assert.equal(Object.isFrozen(CONFIG), true);
   assert.equal(Object.isFrozen(REVIVE_MSG), true);
   assert.equal(Object.isFrozen(MENU_MSG), true);
   assert.equal(Object.isFrozen(TEAMS), true);
   assert.equal(Object.isFrozen(TICKING_AREAS), true);
});

test('revive messages render their arguments', () => {
   assert.match(REVIVE_MSG.revived('Amy', 'Bob'), /Amy revived Bob/);
   assert.match(REVIVE_MSG.progress('Bob', 3), /Bob in 3s/);
   assert.match(REVIVE_MSG.cooldown(7), /7/);
   assert.match(REVIVE_MSG.channeling('Amy'), /Amy/);
});

test('there are 9 teams with unique ids', () => {
   assert.equal(TEAMS.length, 9);
   const ids = new Set(TEAMS.map((team) => team.id));
   assert.equal(ids.size, 9);

   for (const team of TEAMS) {
      assert.equal(typeof team.name, 'string');
      assert.equal(typeof team.color, 'string');
   }
});

test('spawn config points at the overworld', () => {
   assert.equal(SPAWN_CONFIG.dimension, 'overworld');
   assert.equal(typeof SPAWN_CONFIG.x, 'number');
   assert.equal(typeof SPAWN_CONFIG.y, 'number');
   assert.equal(typeof SPAWN_CONFIG.z, 'number');
});

test('every ticking area command is a tickingarea add', () => {
   assert.ok(TICKING_AREAS.length > 0);
   for (const command of TICKING_AREAS) {
      assert.match(command, /^tickingarea add /);
   }
});

test('leaderboard limits and NPC query options', () => {
   assert.equal(MAX_PLAYERS, 10);
   assert.equal(MAX_TEAMS, 10);
   assert.equal(NPCS.length, 3);
   assert.equal(NPC_QUERY_OPTIONS.type, 'minecraft:npc');
   assert.ok(NPC_QUERY_OPTIONS.maxDistance > 0);
});

test('getRankColor cycles through the four colors and repeats the last', () => {
   assert.equal(getRankColor(0), UI.RANKS[0]);
   assert.equal(getRankColor(3), UI.RANKS[3]);
   assert.equal(getRankColor(4), UI.RANKS[3]);
   assert.equal(getRankColor(99), UI.RANKS[3]);
});

test('generateStatsHash changes when a stat changes', () => {
   const map = new Map([['Amy', { kills: 1, deaths: 0 }]]);
   const first = generateStatsHash(map);

   map.set('Amy', { kills: 1, deaths: 1 });
   const second = generateStatsHash(map);

   assert.notEqual(first, second);
   assert.equal(generateStatsHash(new Map()), '');
});

test('resetCache clears every cached text', () => {
   lbCache.lastStatsHash = 'h';
   lbCache.cachedPlayerText = 'text';
   lbCache.cachedTeamText = 'team';
   lbCache.cachedDeathsText = 'deaths';

   resetCache();

   assert.equal(lbCache.lastStatsHash, '');
   assert.equal(lbCache.cachedPlayerText, '');
   assert.equal(lbCache.cachedTeamText, '');
   assert.equal(lbCache.cachedDeathsText, '');
});
