import { world } from '@minecraft/server';
import { CONFIG, TEAMS } from '../../constants/game.js';
import cacheRegistry from '../../shared/CacheRegistry.js';
import { enqueuePlayerMessage } from '../../shared/MessageBatcher.js';
import { logError } from '../../shared/Util.js';
import { hitRegistry } from '../kill/HitTracker.js';
import { killStreak, multiKill } from '../kill/KillAnnouncer.js';
import { isGameRunning } from '../match/State_Game.js';
import {
   aliveTeamDirtyHandler,
   clearDeathLocations,
   deathLocation,
   deleteDeathLocation,
   playerStats,
   removeFromTeamIndex,
   TEAM_LOOKUP,
   teamPlayerIndex,
   teamStats,
} from '../team/State_Team.js';
import { resetAllStats } from '../stats/StatsManager.js';
import { allPlayersCache, inventoryCache, playerCache, playerTeamCache, uhcPlayerIds, uhcPlayersCache } from './State_Cache.js';

function removeCachedPlayerById(list, id) {
   if (!list || list.length === 0) return;
   const index = list.findIndex((p) => p?.id === id);
   if (index === -1) return;
   const lastIndex = list.length - 1;
   if (index !== lastIndex) {
      list[index] = list[lastIndex];
   }
   list.pop();
}

// Roster that built the indexes: player ids and uhc flags in world order.
// Opening a menu calls refreshPlayerCaches() again only to pick up the newest
// Player wrappers, so the roster is compared first and the index work is
// skipped when it did not change.
let rosterIds = [];
let rosterUhc = [];

function invalidateRoster() {
   rosterIds = [];
   rosterUhc = [];
}

export function clearTeamRuntimeState() {
   invalidateRoster();
   for (let i = 0; i < TEAMS.length; i++) {
      teamPlayerIndex.set(TEAMS[i].id, new Set());
   }
}

// Fills nextIds / nextUhc while it compares. The rebuild path below then uses
// the same arrays, so `hasTag('uhc')` runs once per player instead of twice
// when the roster changed (a native call each, on every menu open).
function rosterMatches(players, nextIds, nextUhc) {
   const count = players.length;
   if (count === 0) return false;
   if (count !== rosterIds.length) return false;

   for (let pi = 0; pi < count; pi++) {
      const p = players[pi];
      if (!p?.isValid) return false;
      if (p.id !== rosterIds[pi]) return false;
      const isUhc = p.hasTag('uhc');
      nextIds[pi] = p.id;
      nextUhc[pi] = isUhc;
      if (isUhc !== rosterUhc[pi]) return false;
   }

   // playerCache is cleared by other code paths, so its size guards the skip.
   return playerCache.size === count;
}

export function rebuildTeamRuntimeState(players) {
   clearTeamRuntimeState();

   for (let pi = 0; pi < players.length; pi++) {
      const p = players[pi];
      if (!p) continue;
      if (!p.isValid) continue;

      // Reuse the cached team id and read the dynamic property only on a cache
      // miss: refreshPlayerCaches() runs on every menu open, and a DP read is a
      // native call per player.
      let teamId = playerTeamCache.get(p.id);
      if (typeof teamId !== 'string') {
         const stored = p.getDynamicProperty(CONFIG.key);
         teamId = typeof stored === 'string' && stored.length > 0 ? stored : null;
         if (teamId) playerTeamCache.set(p.id, teamId);
      }
      if (!teamId) continue;
      if (!TEAM_LOOKUP.has(teamId)) continue;

      if (isGameRunning && !uhcPlayerIds.has(p.id)) continue;

      const set = teamPlayerIndex.get(teamId);
      if (set) {
         set.add(p.id);
      }
   }
}

export function refreshPlayerCaches(force = false) {
   const players = world.getPlayers();
   const count = players.length;
   const nextIds = new Array(count);
   const nextUhc = new Array(count);

   if (!force && rosterMatches(players, nextIds, nextUhc)) {
      // Same players and same tags: the arrays and the team index are still
      // right. Only the Player wrappers must be replaced, because a wrapper
      // goes invalid after a reconnect.
      rosterIds = nextIds;
      rosterUhc = nextUhc;

      let ui = 0;
      for (let pi = 0; pi < count; pi++) {
         const p = players[pi];
         playerCache.set(p.id, p);
         allPlayersCache[pi] = p;
         if (rosterUhc[pi]) uhcPlayersCache[ui++] = p;
      }
      uhcPlayersCache.length = ui;
      return;
   }

   allPlayersCache.length = 0;
   uhcPlayersCache.length = 0;
   uhcPlayerIds.clear();

   const onlineIds = new Set();

   for (let pi = 0; pi < count; pi++) {
      const p = players[pi];
      if (!p?.isValid) {
         nextIds[pi] = p?.id ?? null;
         nextUhc[pi] = false;
         continue;
      }

      onlineIds.add(p.id);
      allPlayersCache.push(p);
      playerCache.set(p.id, p);

      const isUhc = p.hasTag('uhc');
      nextIds[pi] = p.id;
      nextUhc[pi] = isUhc;

      if (isUhc) {
         uhcPlayersCache.push(p);
         uhcPlayerIds.add(p.id);
      }
   }

   // Drop only the players that left. Clearing the whole map (as this used to)
   // threw away every online entry, and the 100-tick orphan purge then also
   // dropped the inventory cache of players who were still online.
   playerCache.forEach((_, id) => {
      if (!onlineIds.has(id)) playerCache.delete(id);
   });

   rebuildTeamRuntimeState(players);

   rosterIds = nextIds;
   rosterUhc = nextUhc;
}

export function removePlayerFromRuntimeState(id, teamId) {
   if (teamId === undefined) {
      teamId = playerTeamCache.get(id);
   }

   if (teamId && TEAM_LOOKUP.has(teamId)) {
      removeFromTeamIndex(teamId, id);
   }

   playerTeamCache.delete(id);
}

function removePlayerFromRuntimeStateFull(id, teamId) {
   removePlayerFromRuntimeState(id, teamId);
   playerCache.delete(id);
   hitRegistry.delete(id);
   deleteDeathLocation(id);
   multiKill.delete(id);
   killStreak.delete(id);
   inventoryCache.delete(id);
   uhcPlayerIds.delete(id);
}

export function removePlayerFromAliveRuntimeState(id, teamId) {
   if (!id) return;

   const resolvedTeamId = teamId ?? playerTeamCache.get(id) ?? null;
   uhcPlayerIds.delete(id);

   removeCachedPlayerById(uhcPlayersCache, id);

   if (!resolvedTeamId || !TEAM_LOOKUP.has(resolvedTeamId)) {
      aliveTeamDirtyHandler();
      return;
   }

   removeFromTeamIndex(resolvedTeamId, id);
   aliveTeamDirtyHandler();
}

export function getPlayerInventoryContainer(player) {
   if (!player?.isValid) return null;
   const cached = inventoryCache.get(player.id);
   if (cached) return cached;
   try {
      const container = player.getComponent('minecraft:inventory')?.container ?? null;
      if (container) inventoryCache.set(player.id, container);
      return container;
   } catch (error) {
      logError('Cache', 'Failed to get inventory', error);
      return null;
   }
}

export function purgePlayerCacheOnLeave(id) {
   if (!id) return;

   const teamId = playerTeamCache.get(id);
   const isCounted = !isGameRunning || uhcPlayerIds.has(id);
   const countedTeamId = isCounted ? teamId : null;

   removePlayerFromRuntimeStateFull(id, countedTeamId);

   removeCachedPlayerById(allPlayersCache, id);
   removeCachedPlayerById(uhcPlayersCache, id);

   inventoryCache.delete(id);
   deleteDeathLocation(id);
   // Stats are not deleted here: playerStats is the in-memory source of truth
   // that the next save serializes. Dropping the entry on leave (as this used
   // to) meant a mid-match disconnect erased that player's kills/deaths.

   aliveTeamDirtyHandler();

   cacheRegistry.purgePlayer(id);
}

export function dumpCacheInfo(player) {
   const msg =
      `§b[UHC Cache] Current Sizes:\n` +
      `§7allPlayersCache: §f${allPlayersCache.length}\n` +
      `§7uhcPlayersCache: §f${uhcPlayersCache.length}\n` +
      `§7playerCache: §f${playerCache.size}\n` +
      `§7playerTeamCache: §f${playerTeamCache.size}\n` +
      `§7hitRegistry: §f${hitRegistry.size}\n` +
      `§7multiKill: §f${multiKill.size}\n` +
      `§7killStreak: §f${killStreak.size}\n` +
      `§7inventoryCache: §f${inventoryCache.size}\n` +
      `§7uhcPlayerIds: §f${uhcPlayerIds.size}\n` +
      `§7playerStats (State_Team): §f${playerStats.size}\n` +
      `§7teamStats (State_Team): §f${teamStats.size}\n` +
      `§7deathLocation (State_Team): §f${deathLocation.size}`;
   if (player?.isValid && typeof player.sendMessage === 'function') {
      enqueuePlayerMessage(player, msg);
   } else {
      logError('Cache', 'dumpCacheInfo: invalid player, cannot send message');
   }
}

export function clearRuntimeCaches() {
   hitRegistry.clear();
   multiKill.clear();
   killStreak.clear();
   inventoryCache.clear();
   refreshPlayerCaches(true);
}

export function clearAllCachesIncludingStats() {
   // Clearing memory alone left the dynamic properties (and the scoreboard
   // objectives) intact, so a restart resurrected every stat. resetAllStats()
   // deletes both stores and cancels any pending save.
   resetAllStats();
   clearDeathLocations();
   clearRuntimeCaches();
}
