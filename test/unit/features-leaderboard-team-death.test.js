import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { ItemStack, __test, world } from './mock/minecraft-server.js';
import { captureConsole, makePlayer } from './support.js';

import { clearLookupCache, getStats, getTeamText } from '../../behavior_packs/uhcrun-b/scripts/features/leaderboard/LeaderboardData.js';
import { HandlerCancelNPC, refreshLeaderboard, renderBoard, spawnLeaderboardNPC, updateLeaderboard } from '../../behavior_packs/uhcrun-b/scripts/features/leaderboard/LeaderboardManager.js';
import { UI, lbCache, resetCache } from '../../behavior_packs/uhcrun-b/scripts/constants/leaderboard.js';
import {
   clearAllTeams,
   getPlayerTeam,
   getPlayersByTeam,
   getTeamPlayerCount,
   getTotalTeamPlayers,
   joinTeam,
   leaveTeam,
   playerSetupApplyEndState,
   playerSetupApplyStartState,
   playerSetupClearEffects,
   playerSetupClearItemsKeepCompass,
   setTeam,
} from '../../behavior_packs/uhcrun-b/scripts/features/team/TeamActions.js';
import {
   HandlerOnDeath,
   HandlerOnLeave,
   HandlerOnSpawn,
   HandlerRevive,
   HandlerStartupStats,
   HandlerStartupTeam,
   showVictoryMessage,
} from '../../behavior_packs/uhcrun-b/scripts/features/team/TeamManager.js';
import { handleDeath, HandlerOnHurt } from '../../behavior_packs/uhcrun-b/scripts/features/death/DeathManager.js';
import { hitRegistry, trackHit } from '../../behavior_packs/uhcrun-b/scripts/features/kill/HitTracker.js';
import { allPlayersCache, isUHC, playerCache, playerTeamCache, uhcPlayerIds, uhcPlayersCache } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';
import { deathLocation, playerStats, teamPlayerIndex, teamStats, TEAM_LOOKUP } from '../../behavior_packs/uhcrun-b/scripts/features/team/State_Team.js';
import { deathQueue } from '../../behavior_packs/uhcrun-b/scripts/shared/State_Queue.js';
import { CONFIG, TEAM_MENU } from '../../behavior_packs/uhcrun-b/scripts/constants/game.js';

// --- shared fake dimension for the leaderboard ---------------------------

function makeNpc(...tags) {
   return {
      isValid: true,
      nameTag: '',
      typeId: 'minecraft:npc',
      tags: new Set(tags),
      removed: 0,
      hasTag(tag) {
         return this.tags.has(tag);
      },
      addTag(tag) {
         this.tags.add(tag);
      },
      remove() {
         this.removed++;
      },
   };
}

const fakeDimension = {
   id: 'overworld',
   entities: [],
   calls: 0,
   spawns: [],
   getEntities() {
      this.calls++;
      return this.entities;
   },
   spawnEntity(typeId, location) {
      const npc = makeNpc();
      npc.typeId = typeId;
      npc.location = location;
      this.spawns.push(npc);
      return npc;
   },
   spawnParticle() {},
   spawnItem() {},
   playSound() {},
   runCommand() {},
};

world.getDimension = () => fakeDimension;

// --- reset between tests -------------------------------------------------

function clearObjectives() {
   for (const id of ['uhc_kills', 'uhc_deaths', 'uhc_teamkills', 'kdhistory', 'uhc_teamkills_test']) {
      world.scoreboard.removeObjective(id);
   }
}

function resetWorld() {
   clearObjectives();
   playerCache.clear();
   playerTeamCache.clear();
   uhcPlayerIds.clear();
   uhcPlayersCache.length = 0;
   allPlayersCache.length = 0;
   __test.worldPlayers.length = 0;
   playerStats.clear();
   deathLocation.clear();
   hitRegistry.clear();
   deathQueue.length = 0;
   for (const set of teamPlayerIndex.values()) set.clear();
   for (const entry of teamStats.values()) {
      entry.kills = 0;
      entry.deaths = 0;
   }
   clearLookupCache();
   resetCache();
   fakeDimension.entities = [];
   fakeDimension.calls = 0;
   fakeDimension.spawns.length = 0;
}

beforeEach(resetWorld);

// Scoreboard participants are objects with a displayName in Bedrock, and
// LeaderboardData resolves names through that field.
function participant(name) {
   return { displayName: name };
}

function makeObjective(id, scores) {
   const objective = world.scoreboard.addObjective(id, id);
   for (const [name, score] of Object.entries(scores)) objective.setScore(participant(name), score);
   return objective;
}

// --- LeaderboardData ----------------------------------------------------

test('leaderboard data builds player stats from the scoreboards', () => {
   makeObjective('uhc_kills', { Alice: 3, Bob: 1 });
   makeObjective('uhc_deaths', { Alice: 1 });

   const alice = makePlayer({ id: 'uuid-a', name: 'Alice' });
   playerCache.set(alice.id, alice);
   playerTeamCache.set(alice.id, 'team1');

   const stats = getStats();

   assert.deepEqual(stats.get('Alice'), { kills: 3, deaths: 1, teamId: 'team1', teamLabel: '§cRed' });
   assert.deepEqual(stats.get('Bob'), { kills: 1, deaths: 0, teamId: null, teamLabel: null });
});

test('leaderboard data reuses the score lookup for 100 ticks', () => {
   const objective = makeObjective('uhc_kills', { Alice: 3 });

   assert.equal(getStats().get('Alice').kills, 3);

   objective.setScore(participant('Alice'), 9);
   assert.equal(getStats().get('Alice').kills, 3, 'the lookup is cached inside the TTL');

   clearLookupCache();
   assert.equal(getStats().get('Alice').kills, 9, 'clearing the cache reads the new score');
});

test('leaderboard data returns an empty map without any score', () => {
   assert.equal(getStats().size, 0);
});

test('leaderboard data sorts team text by kills and caches it', () => {
   makeObjective('uhc_teamkills', { '§9Blue': 2, '§cRed': 5 });
   teamPlayerIndex.get('team1').add('uuid-a');
   playerCache.set('uuid-a', makePlayer({ id: 'uuid-a' }));

   const text = getTeamText();

   assert.ok(text.includes('Red'));
   assert.equal(lbCache.cachedTeamText, text);
   assert.ok(text.indexOf('Red') < text.indexOf('Blue'), 'the team with more kills comes first');

   lbCache.cachedTeamText = 'cached';
   assert.equal(getTeamText(), 'cached', 'the same team hash reuses the cached text');
});

// --- LeaderboardManager -------------------------------------------------

test('leaderboard render writes a name tag for each panel', () => {
   const teamNpc = makeNpc('lb:teams');
   const playerNpc = makeNpc('lb:players');
   const deathNpc = makeNpc('lb:deaths');
   const invalidNpc = { isValid: false, hasTag: () => true, nameTag: 'untouched' };
   fakeDimension.entities = [teamNpc, playerNpc, deathNpc, invalidNpc];

   renderBoard();

   for (const npc of [teamNpc, playerNpc, deathNpc]) {
      assert.ok(npc.nameTag.startsWith(UI.HEAD), 'panel starts with the header');
      assert.ok(npc.nameTag.endsWith(UI.FOOT), 'panel ends with the footer');
   }
   assert.equal(invalidNpc.nameTag, 'untouched');

   const before = teamNpc.nameTag;
   renderBoard();
   assert.equal(teamNpc.nameTag, before, 'the second render writes nothing new');
});

test('leaderboard render returns early when the dimension query throws', (t) => {
   const { errors } = captureConsole(t);
   fakeDimension.getEntities = () => {
      throw new Error('no dimension');
   };
   t.after(() => {
      fakeDimension.getEntities = function () {
         this.calls++;
         return this.entities;
      };
   });

   renderBoard();

   assert.ok(errors.some((text) => text.includes('Error getting NPCs')));
});

test('leaderboard render reuses the NPC list until an NPC goes stale', () => {
   const teamNpc = makeNpc('lb:teams');
   fakeDimension.entities = [teamNpc];

   renderBoard();
   assert.equal(fakeDimension.calls, 1, 'the first render scans the dimension');

   renderBoard();
   assert.equal(fakeDimension.calls, 1, 'the second render reuses the cached NPC list');

   teamNpc.isValid = false;
   renderBoard();
   assert.equal(fakeDimension.calls, 2, 'an invalid cached NPC forces a new scan');
});

test('a scheduled board render keeps the text cache it fills', (t) => {
   captureConsole(t);
   makeObjective('uhc_kills', { Alice: 2 });
   fakeDimension.entities = [makeNpc('lb:players')];

   updateLeaderboard();
   __test.advanceTicks(40);

   assert.ok(lbCache.cachedPlayerText.length > 0, 'the render fills the text cache');
   assert.ok(lbCache.lastStatsHash.length > 0, 'the render keeps the hash that validates the cache');
});

test('leaderboard refresh joins several requests into one render', () => {
   fakeDimension.entities = [makeNpc('lb:teams')];
   const before = fakeDimension.calls;

   updateLeaderboard();
   updateLeaderboard();
   refreshLeaderboard();

   __test.advanceTicks(40);

   assert.equal(fakeDimension.calls - before, 1, 'three requests become one render');
});

test('leaderboard spawn replaces the old NPCs and tags the new ones', () => {
   const oldNpc = makeNpc('lb:teams');
   fakeDimension.entities = [oldNpc];

   spawnLeaderboardNPC();
   __test.advanceTicks(20);

   assert.equal(oldNpc.removed, 1, 'the old NPC is removed');
   assert.equal(fakeDimension.spawns.length, 3);

   const [teamsNpc, playersNpc, deathsNpc] = fakeDimension.spawns;
   assert.equal(teamsNpc.typeId, 'minecraft:npc');
   assert.equal(teamsNpc.hasTag('lb:teams'), true);
   assert.equal(playersNpc.hasTag('lb:players'), true);
   assert.equal(deathsNpc.hasTag('lb:deaths'), true);
   assert.equal(teamsNpc.nameTag, '§b§lTOP TEAMS (KILLS)');
});

test('leaderboard cancels only an NPC interaction', (t) => {
   captureConsole(t);
   const npcEvent = { target: { typeId: 'minecraft:npc' } };
   HandlerCancelNPC(npcEvent);
   assert.equal(npcEvent.cancel, true);

   const playerEvent = { target: { typeId: 'minecraft:player' } };
   HandlerCancelNPC(playerEvent);
   assert.notEqual(playerEvent.cancel, true);

   assert.doesNotThrow(() => HandlerCancelNPC(null));
});

// --- TeamActions --------------------------------------------------------

test('team helpers count the players and resolve a team', () => {
   teamPlayerIndex.get('team1').add('p1');
   teamPlayerIndex.get('team1').add('p2');

   assert.equal(getTotalTeamPlayers(), 2);
   assert.equal(getTeamPlayerCount('team1'), 2);
   assert.equal(getTeamPlayerCount('team3'), 0);

   const cached = makePlayer({ id: 'p1' });
   playerTeamCache.set('p1', 'team1');
   assert.equal(getPlayerTeam(cached), 'team1');

   const fromProperty = makePlayer({ id: 'p2', getDynamicProperty: () => 'team2' });
   assert.equal(getPlayerTeam(fromProperty), 'team2');

   const unknown = makePlayer({ id: 'p3', getDynamicProperty: () => 'team99' });
   assert.equal(getPlayerTeam(unknown), null);
   assert.equal(getPlayerTeam(makePlayer({ isValid: false })), null);
});

test('setTeam stores the team, the tag, the stats and the nametag', () => {
   const tags = [];
   const removedTags = [];
   const properties = [];
   const held = new Set();
   const player = makePlayer({
      id: 'set-1',
      name: 'Steve',
      hasTag: (tag) => held.has(tag),
      addTag: (tag) => {
         held.add(tag);
         tags.push(tag);
      },
      removeTag: (tag) => {
         held.delete(tag);
         removedTags.push(tag);
      },
      setDynamicProperty: (key, value) => properties.push([key, value]),
   });
   playerCache.set(player.id, player);

   setTeam(player, 'team1', { scheduleSave: false });

   assert.equal(playerTeamCache.get(player.id), 'team1');
   assert.deepEqual(properties, [[CONFIG.key, 'team1']]);
   assert.deepEqual(tags, ['team1']);
   assert.equal(playerStats.get(player.id).teamId, 'team1');
   assert.equal(teamPlayerIndex.get('team1').has(player.id), true);

   __test.advanceTicks(1);
   assert.equal(player.nameTag, '§c[1]Steve', 'the team index shows in the nametag');

   setTeam(player, null, { scheduleSave: false });

   assert.equal(playerTeamCache.has(player.id), false);
   assert.deepEqual(removedTags, ['team1']);
   __test.advanceTicks(1);
   assert.equal(player.nameTag, 'Steve');
});

test('joinTeam refuses a team when the server is full', () => {
   for (let i = 0; i < CONFIG.maxTotalPlayers; i++) teamPlayerIndex.get('team1').add('full-' + i);

   const messages = [];
   const player = makePlayer({ id: 'late-1', name: 'Late', sendMessage: (text) => messages.push(text) });

   joinTeam(player, 'team2');

   assert.equal(playerTeamCache.has(player.id), false, 'the player stays without a team');
   __test.advanceTicks(1);
   assert.ok(messages.some((text) => text.includes(TEAM_MENU.serverFull(54))));
});

test('joinTeam and leaveTeam change the team', () => {
   const player = makePlayer({ id: 'join-1', name: 'Joiner', getDynamicProperty: () => undefined });
   playerCache.set(player.id, player);

   joinTeam(player, 'team99');
   assert.equal(playerTeamCache.has(player.id), false, 'unknown team id is ignored');

   joinTeam(player, 'team2');
   assert.equal(playerTeamCache.get(player.id), 'team2');

   leaveTeam(player);
   assert.equal(playerTeamCache.has(player.id), false);
});

test('getPlayersByTeam drops ids of players that are gone', () => {
   teamPlayerIndex.get('team1').add('alive-1');
   teamPlayerIndex.get('team1').add('gone-1');
   const alive = makePlayer({ id: 'alive-1' });
   playerCache.set(alive.id, alive);

   assert.deepEqual(getPlayersByTeam('team1'), [alive]);
   assert.equal(teamPlayerIndex.get('team1').has('gone-1'), false);
   assert.deepEqual(getPlayersByTeam('team99'), []);
});

test('player setup keeps one compass and clears the equipment', () => {
   const written = [];
   const compass = new ItemStack('minecraft:compass', 3);
   const items = [compass, new ItemStack('minecraft:stone', 5), new ItemStack('minecraft:compass', 1)];
   const container = {
      size: items.length,
      getItem: (slot) => items[slot],
      setItem: (slot, item) => written.push({ slot, item }),
   };
   const equipment = [];
   const player = makePlayer({
      id: 'setup-1',
      getComponent: (id) => {
         if (id === 'minecraft:inventory') return { container };
         if (id === 'minecraft:equippable') return { setEquipment: (slot, item) => equipment.push({ slot, item }) };
         return undefined;
      },
   });

   playerSetupClearItemsKeepCompass(player);

   assert.equal(written[0].slot, 0);
   assert.equal(compass.amount, 1, 'the kept compass is cut to one');
   assert.deepEqual(written[1], { slot: 1, item: undefined });
   assert.deepEqual(written[2], { slot: 2, item: undefined });
   assert.equal(equipment.length, 5);

   const empty = { size: 1, getItem: () => undefined, setItem: (slot, item) => written.push({ slot, item }) };
   const noCompass = makePlayer({
      id: 'setup-2',
      getComponent: (id) => (id === 'minecraft:inventory' ? { container: empty } : undefined),
   });
   playerSetupClearItemsKeepCompass(noCompass);
   assert.equal(written[written.length - 1].item.typeId, 'minecraft:compass');
});

test('player setup start and end states differ for a team member', (t) => {
   captureConsole(t);

   const adds = [];
   const removes = [];
   const modes = [];
   const tags = [];
   const player = makePlayer({
      id: 'state-1',
      name: 'Member',
      addTag: (tag) => tags.push(tag),
      removeTag: (tag) => tags.push('-'),
      addEffect: (id) => adds.push(id),
      removeEffect: (id) => removes.push(id),
      setGameMode: (mode) => modes.push(mode),
   });
   playerTeamCache.set(player.id, 'team1');

   playerSetupApplyStartState(player);
   assert.deepEqual(tags, ['uhc']);
   assert.equal(uhcPlayerIds.has(player.id), true);
   __test.advanceTicks(1);
   assert.ok(adds.includes('regeneration'));
   assert.ok(adds.includes('conduit_power'));

   adds.length = 0;
   playerSetupApplyEndState(player);
   assert.equal(uhcPlayerIds.has(player.id), false);
   __test.advanceTicks(1);
   assert.deepEqual(adds, ['regeneration']);
   assert.deepEqual(modes, []);

   const spectator = makePlayer({ id: 'state-2', setGameMode: (mode) => modes.push(mode) });
   playerSetupApplyStartState(spectator);
   playerSetupApplyEndState(spectator);
   assert.deepEqual(modes, ['spectator', 'adventure']);
});

test('player setup clears the six uhc effects', (t) => {
   captureConsole(t);
   const removed = [];
   const player = makePlayer({ id: 'clear-1', removeEffect: (id) => removed.push(id) });

   playerSetupClearEffects(player);
   __test.advanceTicks(1);

   assert.deepEqual(removed, ['regeneration', 'blindness', 'invisibility', 'resistance', 'conduit_power', 'slow_falling']);
   playerSetupClearEffects(makePlayer({ isValid: false }));
});

test('clearAllTeams needs an admin executor', () => {
   const player = makePlayer({ id: 'admin-1', name: 'Boss', hasTag: (tag) => tag === 'admin' });
   const properties = [];
   player.setDynamicProperty = (key, value) => properties.push([key, value]);
   playerTeamCache.set(player.id, 'team1');
   teamPlayerIndex.get('team1').add(player.id);
   __test.worldPlayers.push(player);

   const plain = makePlayer({ id: 'plain-1', hasTag: () => false });
   clearAllTeams(plain);
   assert.equal(playerTeamCache.has(player.id), true, 'a non-admin cannot clear the teams');

   clearAllTeams(player);
   assert.equal(playerTeamIndexSize('team1'), 0);
});

function playerTeamIndexSize(teamId) {
   return teamPlayerIndex.get(teamId).size;
}

// --- TeamManager --------------------------------------------------------

test('TeamManager death handler ignores a missing or non-player entity', (t) => {
   captureConsole(t);
   assert.doesNotThrow(() => HandlerOnDeath({}));
   HandlerOnDeath({ deadEntity: makePlayer({ typeId: 'minecraft:zombie' }) });
   HandlerOnDeath({ deadEntity: makePlayer({ id: 'dead-1', isValid: false }) });
   assert.equal(playerStats.has('dead-1'), false);
});

test('TeamManager spawn handler fills the caches and the stats name', (t) => {
   captureConsole(t);
   const player = makePlayer({ id: 'spawn-1', name: 'Spawner', hasTag: (tag) => tag === 'uhc' });

   HandlerOnSpawn({ player, initialSpawn: false });

   assert.equal(playerCache.get(player.id), player);
   assert.equal(allPlayersCache.includes(player), true);
   assert.equal(playerStats.get(player.id).name, 'Spawner');
   assert.equal(isUHC(player), true);
});

test('TeamManager leave handler purges the player caches', (t) => {
   captureConsole(t);
   const player = makePlayer({ id: 'leave-1' });
   playerCache.set(player.id, player);
   playerTeamCache.set(player.id, 'team1');
   uhcPlayerIds.add(player.id);
   uhcPlayersCache.push(player);
   allPlayersCache.push(player);

   HandlerOnLeave({ playerId: player.id });

   assert.equal(playerCache.has(player.id), false);
   assert.equal(playerTeamCache.has(player.id), false);
   assert.equal(uhcPlayerIds.has(player.id), false);
   assert.equal(allPlayersCache.length, 0);

   assert.doesNotThrow(() => HandlerOnLeave({}));
});

test('TeamManager revive handler ignores a bad source or item', (t) => {
   captureConsole(t);
   assert.doesNotThrow(() => HandlerRevive({}));
   assert.doesNotThrow(() => HandlerRevive({ source: makePlayer({ isValid: false }), itemStack: { typeId: 'minecraft:compass' } }));
   assert.doesNotThrow(() => HandlerRevive({ source: makePlayer(), itemStack: { typeId: 'minecraft:apple' } }));
});

test('TeamManager startup builds the scoreboard objectives', (t) => {
   captureConsole(t);
   const player = makePlayer({ id: 'start-1' });
   allPlayersCache.push(player);

   HandlerStartupTeam();

   assert.equal(world.scoreboard.getObjective('kdhistory') !== undefined, true);
   assert.equal(world.scoreboard.getObjective('uhc_kills') !== undefined, true);
   assert.equal(playerCache.get(player.id), player);
});

test('TeamManager startup loads the saved stats', (t) => {
   captureConsole(t);
   world.setDynamicProperty('uhc_playerStats', JSON.stringify({ v: 1, players: { 'uuid-1': { kills: 2, deaths: 1, name: 'Ann' } } }));
   t.after(() => world.setDynamicProperty('uhc_playerStats', undefined));

   HandlerStartupStats();

   assert.deepEqual(playerStats.get('uuid-1'), { kills: 2, deaths: 1, name: 'Ann', teamId: undefined });
});

test('TeamManager victory message goes to the world once', (t) => {
   captureConsole(t);
   const messages = [];
   const original = world.sendMessage;
   world.sendMessage = (text) => messages.push(text);
   t.after(() => {
      world.sendMessage = original;
   });

   showVictoryMessage('team99');
   assert.equal(messages.length, 0, 'an unknown team sends nothing');

   showVictoryMessage('team1', 65);
   __test.advanceTicks(1);

   assert.equal(messages.length, 1);
   assert.ok(messages[0].includes('VICTORY §cRed'));
   assert.ok(messages[0].includes('1m 5s'));
});

// --- DeathManager -------------------------------------------------------

test('death manager ignores a missing or invalid player', (t) => {
   captureConsole(t);
   assert.doesNotThrow(() => handleDeath(null));
   assert.doesNotThrow(() => handleDeath(makePlayer({ isValid: false })));
});

test('death manager records the death, the location and the spectator mode', (t) => {
   captureConsole(t);
   const modes = [];
   const removed = [];
   const particles = [];
   const victim = makePlayer({
      id: 'victim-1',
      name: 'Victim',
      location: { x: 10, y: 70, z: -4.6 },
      dimension: { id: 'overworld', spawnParticle: (name, loc) => particles.push({ name, loc }) },
      setGameMode: (mode) => modes.push(mode),
      removeTag: (tag) => removed.push(tag),
   });
   uhcPlayerIds.add(victim.id);
   playerCache.set(victim.id, victim);

   handleDeath(victim);

   assert.equal(playerStats.get(victim.id).deaths, 1);
   assert.equal(playerStats.get(victim.id).name, 'Victim');
   assert.deepEqual(deathLocation.get(victim.id), { x: 10, y: 70, z: -4 }, 'the location is floored');
   assert.deepEqual(modes, ['spectator']);
   assert.deepEqual(removed, ['uhc']);
   assert.equal(uhcPlayerIds.has(victim.id), false);
   assert.equal(particles.length, 2, 'both death particles spawn');
});

test('death vacuum moves a big loot pile in batches across ticks', (t) => {
   captureConsole(t);
   let moved = 0;
   const items = [];
   for (let i = 0; i < 90; i++) {
      items.push({ isValid: true, typeId: 'minecraft:cobblestone', location: { x: 10, y: 69, z: -4 }, teleport: () => moved++ });
   }
   const dimension = {
      id: 'overworld',
      spawnParticle() {},
      spawnItem() {},
      getEntities: () => items,
      spawnEntity: () => ({ id: 'vac-cart', isValid: true, location: { x: 10, y: 71, z: -4 }, getComponent: () => undefined, remove() {} }),
   };
   const victim = makePlayer({ id: 'vac-1', name: 'Vac', location: { x: 10, y: 70, z: -4 }, dimension });
   uhcPlayerIds.add(victim.id);
   playerCache.set(victim.id, victim);

   handleDeath(victim);

   // Other deaths in this file can leave vacuum jobs in the queue, so the test
   // walks tick by tick instead of assuming the first tick.
   let maxPerTick = 0;
   for (let tick = 0; tick < 30 && moved < 90; tick++) {
      const before = moved;
      __test.advanceTicks(1);
      if (moved - before > maxPerTick) maxPerTick = moved - before;
   }

   assert.equal(moved, 90, 'every item reaches the cart');
   assert.equal(maxPerTick, 40, 'one tick never moves more than one batch');
});

test('death manager credits the killer and skips a team kill', (t) => {
   captureConsole(t);
   const killer = makePlayer({ id: 'killer-1', name: 'Killer', location: { x: 0, y: 70, z: 0 } });
   const victim = makePlayer({
      id: 'victim-2',
      name: 'Victim2',
      location: { x: 1, y: 70, z: 1 },
      dimension: { id: 'overworld', spawnParticle() {} },
   });
   for (const player of [killer, victim]) {
      uhcPlayerIds.add(player.id);
      playerCache.set(player.id, player);
   }
   playerTeamCache.set(killer.id, 'team1');
   playerTeamCache.set(victim.id, 'team2');
   trackHit(killer, victim, 'entityAttack');

   handleDeath(victim);

   assert.equal(playerStats.get(killer.id).kills, 1);
   assert.equal(teamStats.get('team1').kills, 1);
   assert.equal(teamStats.get('team2').deaths, 1);

   const mate = makePlayer({
      id: 'victim-3',
      name: 'Mate',
      location: { x: 2, y: 70, z: 2 },
      dimension: { id: 'overworld', spawnParticle() {} },
   });
   uhcPlayerIds.add(mate.id);
   playerCache.set(mate.id, mate);
   playerTeamCache.set(mate.id, 'team1');
   trackHit(killer, mate, 'entityAttack');

   handleDeath(mate);

   assert.equal(playerStats.get(killer.id).kills, 1, 'a team kill does not add a kill');
   assert.equal(teamStats.get('team1').deaths, 1);
});

test('death manager hurt handler tracks a player hit only', (t) => {
   captureConsole(t);
   const attacker = makePlayer({ id: 'hurt-a' });
   const victim = makePlayer({ id: 'hurt-v' });
   for (const player of [attacker, victim]) {
      uhcPlayerIds.add(player.id);
      playerCache.set(player.id, player);
   }

   HandlerOnHurt({ hurtEntity: victim, damageSource: { damagingEntity: attacker, cause: 'entityAttack' } });
   assert.equal(hitRegistry.get(victim.id).attackerId, attacker.id);

   const mob = makePlayer({ typeId: 'minecraft:zombie', id: 'mob-1' });
   HandlerOnHurt({ hurtEntity: mob, damageSource: { damagingEntity: attacker, cause: 'entityAttack' } });
   assert.equal(hitRegistry.has(mob.id), false, 'a non-player victim is not tracked');

   HandlerOnHurt({});
   HandlerOnHurt({ hurtEntity: victim });
   assert.equal(hitRegistry.get(victim.id).attackerId, attacker.id, 'a sourceless hit keeps the recent player attacker');
});
