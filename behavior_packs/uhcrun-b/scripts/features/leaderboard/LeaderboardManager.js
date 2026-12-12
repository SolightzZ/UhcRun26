import { system } from '@minecraft/server';
import { lbNpcCache, NPCS, NPC_QUERY_OPTIONS, UI, generateStatsHash, resetCache } from '../../constants/leaderboard.js';
import { getOverworld, logError, safeTask } from '../../shared/Util.js';
import { refreshPlayerCaches } from '../cache/CacheManager.js';
import { getStats, getTeamText } from './LeaderboardData.js';
import { getDeathsText, getPlayerText } from './LeaderboardFormat.js';

function collectNpcsByTag(allNpcs) {
   const teamNpcs = [];
   const playerNpcs = [];
   const deathNpcs = [];

   for (let ni = 0; ni < allNpcs.length; ni++) {
      const npcEntity = allNpcs[ni];
      if (!npcEntity?.isValid) continue;
      if (npcEntity.hasTag('lb:teams')) teamNpcs.push(npcEntity);
      else if (npcEntity.hasTag('lb:players')) playerNpcs.push(npcEntity);
      else if (npcEntity.hasTag('lb:deaths')) deathNpcs.push(npcEntity);
   }

   return { pNpcs: playerNpcs, tNpcs: teamNpcs, dNpcs: deathNpcs };
}

// Returns the cached NPC list while every cached entity is still valid, so a
// render only scans the dimension when an NPC was removed or respawned.
function getBoardNpcs() {
   if (lbNpcCache.length > 0) {
      let allValid = true;
      for (let i = 0; i < lbNpcCache.length; i++) {
         if (!lbNpcCache[i]?.isValid) {
            allValid = false;
            break;
         }
      }
      if (allValid) return lbNpcCache;
      lbNpcCache.length = 0;
   }

   const overworldDimension = getOverworld();
   let allNpcs = [];

   try {
      allNpcs = overworldDimension.getEntities(NPC_QUERY_OPTIONS);
   } catch (error) {
      logError('LeaderboardNPC', 'Error getting NPCs', error);
      return [];
   }

   for (let ni = 0; ni < allNpcs.length; ni++) {
      if (allNpcs[ni]?.isValid) lbNpcCache.push(allNpcs[ni]);
   }

   return lbNpcCache;
}

export function renderBoard() {
   const allNpcs = getBoardNpcs();

   if (!allNpcs.length) return;

   const { pNpcs: playerNpcs, tNpcs: teamNpcs, dNpcs: deathNpcs } = collectNpcsByTag(allNpcs);

   if (!teamNpcs.length && !playerNpcs.length && !deathNpcs.length) return;

   const playerStats = getStats();

   // One hash per render serves both player + deaths text (it used to run
   // once per panel on the same map).
   const statsHash = generateStatsHash(playerStats);

   if (teamNpcs.length) {
      const teamText = getTeamText();
      updateNpcText(teamNpcs, `${UI.HEAD}${teamText}${UI.FOOT}`);
   }

   if (playerNpcs.length) {
      const playerText = getPlayerText(playerStats, statsHash);
      updateNpcText(playerNpcs, `${UI.HEAD}${playerText}${UI.FOOT}`);
   }

   if (deathNpcs.length) {
      const deathsText = getDeathsText(playerStats, statsHash);
      updateNpcText(deathNpcs, `${UI.HEAD}${deathsText}${UI.FOOT}`);
   }
}

function updateNpcText(npcList, displayText) {
   for (let ni = 0; ni < npcList.length; ni++) {
      const npcEntity = npcList[ni];
      if (!npcEntity?.isValid) continue;
      if (typeof npcEntity.nameTag !== 'string') continue;
      if (npcEntity.nameTag === displayText) continue;
      npcEntity.nameTag = displayText;
   }
}

function spawnLeaderboardNPCNow() {
   try {
      const overworldDimension = getOverworld();

      const existingNpcs = overworldDimension.getEntities(NPC_QUERY_OPTIONS);
      for (let ni = 0; ni < existingNpcs.length; ni++) {
         try {
            existingNpcs[ni].remove();
         } catch (error) {
            logError('LeaderboardNPC', 'Failed to remove existing NPC', error);
         }
      }

      for (let ni = 0; ni < NPCS.length; ni++) {
         const npcConfig = NPCS[ni];
         try {
            const newNpcEntity = overworldDimension.spawnEntity('minecraft:npc', {
               x: npcConfig.x,
               y: npcConfig.y,
               z: npcConfig.z,
            });

            if (ni === 0) {
               newNpcEntity.nameTag = '§b§lTOP TEAMS (KILLS)';
               newNpcEntity.addTag('lb:teams');
            } else if (ni === 1) {
               newNpcEntity.nameTag = '§e§lTOP PLAYERS (KILLS)';
               newNpcEntity.addTag('lb:players');
            } else if (ni === 2) {
               newNpcEntity.nameTag = '§c§lTOP PLAYERS (DEATHS)';
               newNpcEntity.addTag('lb:deaths');
            }
         } catch (error) {
            logError('LeaderboardNPC', 'Failed to spawn leaderboard NPC ' + ni, error);
         }
      }

      // The old NPCs are gone, so the cached list and the cached text must go
      // too. This is the one place that invalidates them.
      resetCache();
      updateLeaderboard();
   } catch (error) {
      logError('LeaderboardNPC', 'Failed to spawn leaderboard NPC', error);
   }
}

// Coalesces overlapping render requests (join-storm: one refresh per join)
// into a single delayed render. A pending request absorbs later ones; if
// any of them needs a player-cache refresh, the merged run refreshes.
let boardTaskPending = false;
let boardTaskNeedsPlayerRefresh = false;

function scheduleBoardRender({ refreshPlayers, delay }) {
   boardTaskNeedsPlayerRefresh = boardTaskNeedsPlayerRefresh || refreshPlayers;
   if (boardTaskPending) return;
   boardTaskPending = true;
   system.runTimeout(safeTask('Leaderboard', () => {
      const needRefresh = boardTaskNeedsPlayerRefresh;
      boardTaskPending = false;
      boardTaskNeedsPlayerRefresh = false;
      // Do not reset the text cache here: the render itself reuses it and a
      // reset would rebuild every panel on every join. The cache is keyed by
      // a stats hash, so a changed score still rebuilds that panel.
      if (needRefresh) refreshPlayerCaches();
      renderBoard();
   }), delay);
}

export function updateLeaderboard() {
   scheduleBoardRender({ refreshPlayers: true, delay: 40 });
}

export function refreshLeaderboard() {
   scheduleBoardRender({ refreshPlayers: false, delay: 20 });
}

export function spawnLeaderboardNPC() {
   system.runTimeout(safeTask('LeaderboardNPC', spawnLeaderboardNPCNow), 20);
}

export function HandlerCancelNPC(eventData) {
   try {
      const { target } = eventData;
      if (target?.typeId === 'minecraft:npc') {
         eventData.cancel = true;
      }
   } catch (error) {
      logError('LeaderboardNPC', 'HandlerCancelNPC error', error);
   }
}
