import { ItemStack, system } from '@minecraft/server';
import { enqueueAddEffect } from '../../shared/AddEffectBatcher.js';
import { deathBatchRunning, deathQueue, enqueueDeath, setDeathBatchRunning } from '../../shared/State_Queue.js';
import { createItemQueryOptions, createLoc, freeLoc, logError, logWarn, safeTask, setSpectator } from '../../shared/Util.js';
import { removePlayerFromAliveRuntimeState } from '../cache/CacheManager.js';
import { enqueueItemVacuum } from '../cache/ItemVacuum.js';
import { isUHC, playerTeamCache, uhcPlayerIds } from '../cache/State_Cache.js';
import { hitRegistry, resolveKiller, trackHit } from '../kill/HitTracker.js';
import { handleFirstBlood, handleKillStreak, handleMultiKill, incrementPairHistory, killStreak, multiKill } from '../kill/KillAnnouncer.js';
import { teamKillObj, uhcDeathsObj, uhcKillsObj } from '../match/State_Game.js';
import { mergePlayerStats, recordSurvivedLast } from '../rank/RankData.js';
import { cancelReviveForPlayer } from '../revive/ReviveManager.js';
import { REVIVE_ITEM_ID } from '../revive/State_Revive.js';
import { scheduleSaveStats, setStatScore } from '../stats/StatsManager.js';
import { playerStats, setDeathLocation, setPlayerStats, TEAM_LOOKUP, teamPlayerIndex, teamStats } from '../team/State_Team.js';
import { getDeathDisplayInfo, resolveDeathCause, sendDeathMessage } from './DeathUI.js';

const PLAYER_TYPE = 'minecraft:player';

const DEATH_BATCH_SIZE = Object.freeze({
   NORMAL: 5,
   BURST: 10,
   BURST_THRESHOLD: 20,
});

// A TNT kill can drop 150 items, and every move is a native teleport call, so
// the loot is moved to the vacuum cart in fixed batches over several ticks.
// Items wait on the ground until their batch runs, so nothing is lost.
const VACUUM_TELEPORT_BATCH = 40;

// One hopper minecart per death vacuums the dropped loot. Carts tick every
// tick and keep their inventory forever, so they must not outlive the match.
const vacuumCarts = new Map();

function trackVacuumCart(cart) {
   if (!cart?.isValid) return;
   vacuumCarts.set(cart.id, cart);
}

export function clearVacuumCarts() {
   if (vacuumCarts.size === 0) return;

   let removed = 0;
   vacuumCarts.forEach((cart) => {
      try {
         if (!cart?.isValid) return;
         try {
            // Drop the contents first: removing a loaded cart would spray
            // item entities across the map as the next match starts.
            cart.getComponent('minecraft:inventory')?.container?.clearAll();
         } catch {}
         cart.remove();
         removed++;
      } catch (error) {
         logError('DeathManager', 'Failed to remove vacuum cart', error);
      }
   });

   vacuumCarts.clear();
   if (removed > 0) logWarn('DeathManager', `Removed ${removed} death vacuum carts`);
}

function teleportItemsToCart(cart, cartLoc, dim, items, index) {
   const end = Math.min(index + VACUUM_TELEPORT_BATCH, items.length);
   for (let ii = index; ii < end; ii++) {
      const item = items[ii];
      if (!item?.isValid) continue;
      try {
         item.teleport(cartLoc, { dimension: dim });
      } catch (error) {
         logError('DeathManager', 'Failed to teleport item to vacuum cart', error);
      }
   }

   if (end < items.length && cart?.isValid) {
      system.runTimeout(safeTask('DeathManager', () => teleportItemsToCart(cart, cartLoc, dim, items, end)), 1);
   }
}

function deferredDeathCleanup(player, snapX, snapY, snapZ) {
   try {
      if (!player || !player.isValid) return;

      enqueueItemVacuum(() => {
         try {
            if (!player || !player.isValid) return;
            const activeDim = player.dimension;
            if (!activeDim) return;

            const spawnLoc = createLoc(snapX, snapY + 1.5, snapZ);

            try {
               activeDim.spawnItem(new ItemStack(REVIVE_ITEM_ID, 1), spawnLoc);
            } catch (error) {
               logError('DeathManager', 'Failed to spawn player head', error);
            }

            let items = [];
            try {
               items = activeDim.getEntities(createItemQueryOptions(snapX, snapY, snapZ));
            } catch (error) {
               logError('DeathManager', 'Failed to query death items', error);
               freeLoc(spawnLoc);
               return;
            }

            // Nothing but revive heads on the ground: a cart would tick
            // forever to collect nothing, so skip spawning one. Count real
            // drops, because the head spawn above can fail.
            let dropCount = 0;
            for (let ii = 0, iLen = items.length; ii < iLen; ii++) {
               const entry = items[ii];
               if (!entry?.isValid) continue;
               if (entry.typeId === REVIVE_ITEM_ID) continue;
               dropCount++;
            }

            if (dropCount === 0) {
               freeLoc(spawnLoc);
               return;
            }

            let cart = null;
            try {
               cart = activeDim.spawnEntity('minecraft:hopper_minecart', spawnLoc);
            } catch (error) {
               logError('DeathManager', 'Failed to spawn hopper minecart', error);
            } finally {
               freeLoc(spawnLoc);
            }

            if (!cart || !cart.isValid) return;
            trackVacuumCart(cart);
            teleportItemsToCart(cart, cart.location, activeDim, items, 0);
         } catch (error) {
            logError('DeathManager', 'Item vacuum execution failed', error);
         }
      });
   } catch (error) {
      logError('DeathManager', 'Deferred spectator transition failed', error);
   }
}

function processDeathBatch() {
   let count = 0;
   const dynamicBatch = deathQueue.length > DEATH_BATCH_SIZE.BURST_THRESHOLD ? DEATH_BATCH_SIZE.BURST : DEATH_BATCH_SIZE.NORMAL;

   while (count < dynamicBatch) {
      const entry = deathQueue.shift();
      if (!entry) break;
      const player = entry.player;
      if (!player?.isValid) continue;
      const deathInfo = getDeathDisplayInfo(player);
      sendDeathMessage(player, deathInfo);
      count++;
   }

   if (deathQueue.length === 0) {
      setDeathBatchRunning(false);
      return;
   }

   system.runTimeout(safeTask('DeathManager', processDeathBatch), 1);
}

function showDeathScreenshot(player) {
   if (!player?.isValid) return;

   enqueueDeath({ player });

   if (deathBatchRunning) return;

   setDeathBatchRunning(true);
   system.run(safeTask('DeathManager', processDeathBatch));
}

function processVictimDeath(player, victimTeamId, loc) {
   const id = player.id;

   removePlayerFromAliveRuntimeState(id, victimTeamId);

   if (victimTeamId) {
      const teamMembers = teamPlayerIndex.get(victimTeamId);
      if (teamMembers && teamMembers.size === 0) {
         recordSurvivedLast(player.name);
      }
   }

   if (!loc) return;

   const dim = player.dimension;
   if (!dim) return;

   setDeathLocation(id, loc);

   const pLoc = { x: loc.x, y: loc.y + 4.5, z: loc.z };
   dim.spawnParticle('so:light2', pLoc);
   pLoc.y = loc.y + 6.5;
   dim.spawnParticle('so:light5', pLoc);

   const snapX = loc.x;
   const snapY = loc.y;
   const snapZ = loc.z;

   player.removeTag('uhc');
   uhcPlayerIds.delete(player.id);

   setSpectator(player);

   system.runTimeout(() => {
      deferredDeathCleanup(player, snapX, snapY, snapZ);
   }, 1);

   system.runTimeout(() => {
      enqueueAddEffect(player, 'conduit_power', 999999, { amplifier: 0, showParticles: false });
   }, 20);

   const victimPs = playerStats.get(id) ?? { kills: 0, deaths: 0 };
   victimPs.deaths++;
   victimPs.name = player.name;

   if (victimTeamId) {
      victimPs.teamId = victimTeamId;
   }

   setPlayerStats(id, victimPs);
   setStatScore(uhcDeathsObj, player.name, victimPs.deaths);

   const teamEntry = teamStats.get(victimTeamId);
   if (teamEntry) {
      teamEntry.deaths++;
   }
}

function processKillerRewards(killer, victimPlayer, victimTeamId) {
   const killerId = killer.id;
   const killerTeamId = playerTeamCache.get(killerId);

   if (killerTeamId && killerTeamId === victimTeamId) {
      hitRegistry.delete(victimPlayer.id);
      return;
   }

   incrementPairHistory(killer, victimPlayer);

   const killerPs = playerStats.get(killerId) ?? { kills: 0, deaths: 0 };
   killerPs.kills++;
   killerPs.name = killer.name;

   if (killerTeamId) {
      killerPs.teamId = killerTeamId;
   }

   setPlayerStats(killerId, killerPs);
   setStatScore(uhcKillsObj, killer.name, killerPs.kills);

   mergePlayerStats(killer.name, { kills: 1, teamId: killerTeamId });

   const teamEntry = teamStats.get(killerTeamId);

   if (teamEntry) {
      teamEntry.kills++;
   }

   if (teamKillObj && killerTeamId) {
      const teamInfo = TEAM_LOOKUP.get(killerTeamId);
      if (teamInfo) {
         const label = `${teamInfo.color}${teamInfo.name}`;
         teamKillObj.addScore(label, 1);
      }
   }

   handleFirstBlood(killer, victimPlayer);
   handleMultiKill(killer);
   handleKillStreak(killer);
}

export function handleDeath(player) {
   if (!player || !player.isValid) return;

   cancelReviveForPlayer(player.id);

   const victimTeamId = playerTeamCache.get(player.id);
   const killer = resolveKiller(player.id);
   const cause = resolveDeathCause(player.id);

   if (isUHC(player)) {
      processVictimDeath(player, victimTeamId, player.location);
      mergePlayerStats(player.name, { deaths: 1, teamId: victimTeamId });
      killStreak.set(player.id, 0);
      multiKill.delete(player.id);
      showDeathScreenshot(player);
   }

   if (cause === 'player' && killer && isUHC(killer) && killer !== player) {
      processKillerRewards(killer, player, victimTeamId);
   }

   scheduleSaveStats();

   hitRegistry.delete(player.id);
}

export function HandlerOnHurt(ev) {
   const hurt = ev.hurtEntity;
   if (!hurt) return;
   if (hurt.typeId !== PLAYER_TYPE) return;

   const source = ev.damageSource;
   const attacker = source?.damagingEntity;
   const cause = source?.cause;

   if (!attacker || attacker.typeId !== PLAYER_TYPE) {
      trackHit(null, hurt, cause);
      return;
   }

   if (!isUHC(attacker) || !isUHC(hurt)) {
      trackHit(null, hurt, cause);
      return;
   }

   trackHit(attacker, hurt, cause);
}
