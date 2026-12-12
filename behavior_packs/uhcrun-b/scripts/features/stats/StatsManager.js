import { system, world } from '@minecraft/server';
import { DP_SIZE_LIMIT, TEAMS } from '../../constants/game.js';
import { fitsUtf8ByteLimit, logError, logWarn, utf8ByteLength } from '../../shared/Util.js';
import { playerCache } from '../cache/State_Cache.js';
import { setStatsDirty, setStatsSaveTask, statsDirty, statsSaveTask } from '../match/State_Game.js';
import { clearPlayerStats, playerStats, setTeamStats, teamStats } from '../team/State_Team.js';

const _sbIdToUuid = new Map();
const SB_ID_CACHE_MAX = 1024;
const LEGACY_PLAYER_MAP_KEY = 'PlayerDynamic';
let _legacyMigrated = false;

// Kills/deaths are written to the scoreboard under a fake participant name
// ("uhc: <playerName>") instead of the player's ScoreboardIdentity. A real
// identity's displayName degrades to the raw player UUID once the player
// leaves, while a fake string entry keeps the name forever. Readers
// (leaderboard, ranks) strip this prefix; see resolveParticipantName().
export const SCORE_NAME_PREFIX = 'uhc: ';
// Compiled once: resolveParticipantName runs for every participant of every
// scoreboard scan (leaderboard renders and rank menus).
const NUMERIC_ID_RE = /^-?\d+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function scoreboardName(playerName) {
   return SCORE_NAME_PREFIX + playerName;
}

export function stripScoreNamePrefix(name) {
   if (typeof name !== 'string') return name;
   return name.startsWith(SCORE_NAME_PREFIX) ? name.slice(SCORE_NAME_PREFIX.length) : name;
}

const _legacyMergedObjectives = new Set();

// The code before this change wrote kills/deaths under the player's real
// ScoreboardIdentity. This code writes a fake `uhc: <name>` entry. Both resolve
// to the same player name, and the leaderboard keeps the last one it reads, so
// the old score silently disappeared. Merge the old score into the new name
// once per objective.
export function mergeLegacyStatNames(objective) {
   if (!objective) return;
   const key = objective.id ?? 'objective';
   if (_legacyMergedObjectives.has(key)) return;

   let participants;
   try {
      participants = objective.getParticipants();
   } catch (error) {
      logError('Stats', 'Failed to read scoreboard participants', error);
      return;
   }
   if (!participants) return;

   // Marked only after a successful read: a failed read must not stop the merge
   // for the rest of the session.
   _legacyMergedObjectives.add(key);

   for (let i = 0; i < participants.length; i++) {
      const participant = participants[i];
      const name = participant?.displayName;
      if (typeof name !== 'string' || name.length === 0) continue;
      if (name.startsWith(SCORE_NAME_PREFIX)) continue;
      // An identity that already lost its name carries a UUID or a numeric id,
      // and there is no readable name to merge into.
      if (NUMERIC_ID_RE.test(name) || UUID_RE.test(name)) continue;

      let oldScore;
      try {
         oldScore = objective.getScore(participant) ?? 0;
      } catch {
         continue;
      }

      const newName = SCORE_NAME_PREFIX + name;
      let newScore = 0;
      try {
         newScore = objective.getScore(newName) ?? 0;
      } catch {}

      // Write the new entry before removing the old one: a failed write must not
      // lose the score.
      try {
         objective.setScore(newName, oldScore + newScore);
      } catch (error) {
         logError('Stats', `Failed to merge the old score of ${name}`, error);
         continue;
      }

      try {
         objective.removeParticipant(participant);
      } catch (error) {
         logError('Stats', `Failed to remove the old entry of ${name}`, error);
      }
   }
}

// Write a stat entry under the prefixed name, after the one-time merge of any
// entry the old code wrote under a real identity.
export function setStatScore(objective, playerName, score) {
   if (!objective || typeof playerName !== 'string' || playerName.length === 0) return;
   mergeLegacyStatNames(objective);
   try {
      objective.setScore(scoreboardName(playerName), score);
   } catch (error) {
      logError('Stats', `Failed to write the score of ${playerName}`, error);
   }
}

function migrateLegacyPlayerDynamic() {
   if (_legacyMigrated) return;
   _legacyMigrated = true;
   try {
      const raw = world.getDynamicProperty(LEGACY_PLAYER_MAP_KEY);
      if (!raw) return;
      const names = JSON.parse(raw);
      let migrated = 0;
      const entries = Object.entries(names);
      for (let ei = 0; ei < entries.length; ei++) {
         const [id, name] = entries[ei];
         const existing = playerStats.get(id);
         if (existing) {
            if (!existing.name || existing.name !== name) {
               existing.name = name;
               migrated++;
            }
         } else {
            playerStats.set(id, { kills: 0, deaths: 0, name: name, teamId: null });
            migrated++;
         }
      }
      world.setDynamicProperty(LEGACY_PLAYER_MAP_KEY, undefined);
      if (migrated > 0) {
         logWarn('Stats', `Migrated ${migrated} entries from PlayerDynamic → playerStats, legacy key cleared`);
      }
   } catch (err) {
      logError('Stats', 'Migration of PlayerDynamic failed, leaving legacy key intact', err);
   }
}

export function recordPlayerName(player) {
   if (!player?.id || !player?.name) return;
   const ps = playerStats.get(player.id);
   if (ps && ps.name === player.name) return;
   const existing = ps ?? { kills: 0, deaths: 0 };
   existing.name = player.name;
   playerStats.set(player.id, existing);
   scheduleSaveStats();
}

function getPlayerDisplayName(playerId) {
   if (!playerId) return null;
   return playerStats.get(playerId)?.name || null;
}

export function recordScoreboardId(player) {
   if (!player?.scoreboardIdentity?.id) return;
   const identityId = player.scoreboardIdentity.id;
   if (!_sbIdToUuid.has(identityId) && _sbIdToUuid.size >= SB_ID_CACHE_MAX) {
      _sbIdToUuid.delete(_sbIdToUuid.keys().next().value);
   }
   _sbIdToUuid.set(identityId, player.id);
}

export function resolveParticipantName(participant) {
   if (!participant) return null;

   const dn = participant.displayName;

   // Entries written by this addon already carry the prefix, so strip it before
   // paying for two regex tests.
   if (typeof dn === 'string' && dn.startsWith(SCORE_NAME_PREFIX)) {
      return dn.slice(SCORE_NAME_PREFIX.length);
   }

   const isNumericId = typeof dn === 'string' && NUMERIC_ID_RE.test(dn);
   const isUuid = typeof dn === 'string' && UUID_RE.test(dn);

   if (dn && typeof dn === 'string' && !isNumericId && !isUuid) return dn;

   if (isUuid) {
      const stored = getPlayerDisplayName(dn);
      if (stored) return stored;
   }

   try {
      const entity = participant.getEntity();
      if (entity?.name) return entity.name;
   } catch {}

   const uuid = _sbIdToUuid.get(participant.id);
   if (uuid) {
      const stored = getPlayerDisplayName(uuid);
      if (stored) return stored;
   }

   // Unresolved player identity: the display name degraded to the raw UUID.
   // There is no readable name left, so report none instead of a UUID string.
   if (isUuid) return null;

   return dn || null;
}

function clearStatsDynamicProperties() {
   world.setDynamicProperty('uhc_teamStats', undefined);
   world.setDynamicProperty('uhc_playerStats', undefined);
}

const SCOREBOARD_STAT_OBJECTIVES = Object.freeze(['uhc_kills', 'uhc_deaths', 'uhc_teamkills', 'kdhistory']);

// Scoreboard-side stats are per-season: resetAllStats() wipes them together
// with the dynamic-property payloads. `uhc_ranks` is the all-time store and is
// never cleared here.
export function clearStatsScoreboards() {
   const scoreboard = world.scoreboard;
   if (!scoreboard) return;

   for (let oi = 0; oi < SCOREBOARD_STAT_OBJECTIVES.length; oi++) {
      const objectiveId = SCOREBOARD_STAT_OBJECTIVES[oi];
      try {
         const objective = scoreboard.getObjective(objectiveId);
         if (!objective) continue;
         const participants = objective.getParticipants();
         for (let pi = 0; pi < participants.length; pi++) {
            objective.removeParticipant(participants[pi]);
         }
      } catch (error) {
         logError('Stats', `Failed to clear scoreboard objective ${objectiveId}`, error);
      }
   }
}

// One-time at world start: the leaderboard and the rank menus read these
// objectives before anyone dies, so merge the old identity entries now instead
// of waiting for the first write.
export function mergeLegacyStatScores() {
   const scoreboard = world.scoreboard;
   if (!scoreboard) return;

   for (let i = 0; i < SCOREBOARD_STAT_OBJECTIVES.length; i++) {
      const objectiveId = SCOREBOARD_STAT_OBJECTIVES[i];
      // Only kills/deaths were ever keyed by a player identity.
      if (objectiveId !== 'uhc_kills' && objectiveId !== 'uhc_deaths') continue;
      let objective;
      try {
         objective = scoreboard.getObjective(objectiveId);
      } catch {
         continue;
      }
      if (objective) mergeLegacyStatNames(objective);
   }
}

export function resetAllStats() {
   // A save scheduled before the reset would fire 200 ticks later and recreate
   // the keys deleted below, so cancel it and drop the dirty flag first.
   if (statsSaveTask !== null) {
      try {
         system.clearRun(statsSaveTask);
      } catch {}
      setStatsSaveTask(null);
   }
   setStatsDirty(false);

   for (let i = 0; i < TEAMS.length; i++) {
      const team = TEAMS[i];
      setTeamStats(team.id, { kills: 0, deaths: 0 });
   }

   clearPlayerStats();
   clearStatsDynamicProperties();
   clearStatsScoreboards();
   _legacyMergedObjectives.clear();
}

// One tick pays the whole cost of a save: JSON.stringify of every stored player
// plus one Dynamic Property write. 600 ticks (30 s) keeps that cost rare during
// a fight. Match end and reset still call flushStatsNow() for an immediate
// write, so only a crash loses the last 30 s.
const STATS_SAVE_DELAY_TICKS = 600;

export function scheduleSaveStats() {
   setStatsDirty(true);
   if (statsSaveTask !== null) return;
   setStatsSaveTask(system.runTimeout(runSaveStats, STATS_SAVE_DELAY_TICKS));
}

// A save that keeps failing (corrupt payload) must not reschedule itself and
// flood the log forever. After this many tries the dirty flag stays set, so the
// next real stats change tries again.
const MAX_SAVE_RETRIES = 3;
let saveRetryCount = 0;

function runSaveStats() {
   setStatsSaveTask(null);
   if (!statsDirty) return;

   // Keep the dirty flag until every store is on disk. Clearing it first meant a
   // failed (or oversized) write was never retried and the data was lost.
   const teamStatus = saveTeamStats();
   const playerStatus = savePlayerStats();

   if (teamStatus === SAVE_OK && playerStatus === SAVE_OK) {
      saveRetryCount = 0;
      setStatsDirty(false);
      return;
   }

   // SAVE_TOO_LARGE is deterministic: retrying on the same delay only spams the
   // log. Leave it dirty (addon:db shows the state) and retry on the next real
   // change instead.
   if (teamStatus === SAVE_RETRY || playerStatus === SAVE_RETRY) {
      saveRetryCount++;
      if (saveRetryCount <= MAX_SAVE_RETRIES) {
         scheduleSaveStats();
      } else {
         logWarn('Stats', `Save failed ${saveRetryCount} times, waiting for the next stats change`);
      }
   }
}

export function flushStatsNow() {
   if (!statsDirty) return;
   if (statsSaveTask !== null) {
      system.clearRun(statsSaveTask);
      setStatsSaveTask(null);
   }
   runSaveStats();
}

// Payload schema versions. `uhc_teamStats` stays a flat map (9 fixed teams, no
// migration value); `uhc_playerStats` wraps its map as { v, players } so future
// field changes can migrate in TeamManager.loadStatsFromWorld(). v0 = the
// original flat map, still readable by the loader.
export const STATS_SCHEMA_VERSION = 1;

// Single source for the stats payload shape: the save path and the DB gauge
// both go through this, so "memory bytes" in `addon:db` match written bytes.
export function serializeStatsPayload(map, versioned) {
   const data = Object.fromEntries(map);
   return JSON.stringify(versioned ? { v: STATS_SCHEMA_VERSION, players: data } : data);
}

const SAVE_OK = 0;
const SAVE_RETRY = 1;
const SAVE_TOO_LARGE = 2;

function saveStatsToWorld(key, map, label, versioned) {
   try {
      const json = serializeStatsPayload(map, versioned);
      if (!json) return SAVE_RETRY;
      if (!fitsUtf8ByteLimit(json, DP_SIZE_LIMIT)) {
         const bytes = utf8ByteLength(json);
         logWarn('Stats', `${label} save skipped: ${bytes}B exceeds DP limit ${DP_SIZE_LIMIT}B (${((bytes / DP_SIZE_LIMIT) * 100).toFixed(1)}%)`);
         return SAVE_TOO_LARGE;
      }
      world.setDynamicProperty(key, json);
      return SAVE_OK;
   } catch (error) {
      logError('Stats', `saveStats ${label} failed`, error);
      return SAVE_RETRY;
   }
}

function saveTeamStats() {
   return saveStatsToWorld('uhc_teamStats', teamStats, 'teamStats', false);
}

// Last resort before giving up on an oversized save: drop offline entries that
// hold no stat at all. Without this the payload stays over the DP limit and
// every later save is skipped, so all stats stop being written.
export function pruneEmptyStats() {
   const removable = [];
   playerStats.forEach((ps, id) => {
      if (!ps || (ps.kills ?? 0) > 0 || (ps.deaths ?? 0) > 0) return;
      if ((ps.wins ?? 0) > 0 || (ps.survivedLast ?? 0) > 0 || (ps.games ?? 0) > 0) return;
      if (playerCache.has(id)) return;
      removable.push(id);
   });
   for (let i = 0; i < removable.length; i++) playerStats.delete(removable[i]);
   return removable.length;
}

function savePlayerStats() {
   // Prune every save, not only on overflow: the payload only grows with stored
   // players, and a smaller map means a shorter stringify in this same tick.
   const removed = pruneEmptyStats();
   if (removed > 0) logWarn('Stats', `Pruned ${removed} empty playerStats entries before save`);

   const status = saveStatsToWorld('uhc_playerStats', playerStats, 'playerStats', true);
   if (status === SAVE_TOO_LARGE) {
      logWarn('Stats', 'playerStats still exceeds the DP limit after pruning empty entries');
   }
   return status;
}

