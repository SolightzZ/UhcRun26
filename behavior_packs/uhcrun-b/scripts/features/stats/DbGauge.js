import { system, world } from '@minecraft/server';
import { DP_SIZE_LIMIT } from '../../constants/game.js';
import { utf8ByteLength } from '../../shared/Util.js';
import { playerTeamCache } from '../cache/State_Cache.js';
import { statsDirty } from '../match/State_Game.js';
import { getRankSnapshot } from '../rank/RankData.js';
import { playerStats, teamStats } from '../team/State_Team.js';
import { serializeStatsPayload } from './StatsManager.js';

// Read-only gauge for the "database" layer: Dynamic Properties (world stats +
// ranks), the scoreboard objectives used as a store, and the per-player team DP.
// It never writes and never schedules work, so it is safe to run mid-match.
// See PERFORMANCE.md §10 (addon:db).

const PLAYER_STATS_KEY = 'uhc_playerStats';
const TEAM_STATS_KEY = 'uhc_teamStats';
const SCOREBOARD_OBJECTIVES = Object.freeze(['uhc_kills', 'uhc_deaths', 'uhc_teamkills', 'kdhistory']);

function formatBytes(bytes) {
   return String(bytes).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function formatSerialize(mem) {
   return mem.ms < 0 ? 'skipped (clean)' : mem.ms + 'ms';
}

function percentOfLimit(bytes) {
   return ((bytes / DP_SIZE_LIMIT) * 100).toFixed(1) + '%';
}

function readStored(key) {
   try {
      const raw = world.getDynamicProperty(key);
      if (typeof raw !== 'string' || raw.length === 0) return { raw: '', bytes: 0 };
      return { raw, bytes: utf8ByteLength(raw) };
   } catch {
      return { raw: '', bytes: 0 };
   }
}

// v1+ playerStats payloads wrap the map: { v: 1, players: { ... } }. Older
// saves are the flat map itself, so accept both.
function storedEntryCount(raw, versionedField) {
   if (!raw) return 0;
   try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 0;
      const data = versionedField && parsed[versionedField] && typeof parsed[versionedField] === 'object' ? parsed[versionedField] : parsed;
      return Object.keys(data).length;
   } catch {
      return 0;
   }
}

// Mirrors what a save would cost right now (same serializer as the save path).
// `serialize` is the measured cost of building the payload and measuring bytes.
function memoryStats(map, versioned) {
   const startedAt = Date.now();
   let json = null;
   try {
      json = serializeStatsPayload(map, versioned);
   } catch {
      return { count: map.size, bytes: 0, ms: Date.now() - startedAt };
   }
   if (!json) return { count: map.size, bytes: 0, ms: Date.now() - startedAt };
   const bytes = utf8ByteLength(json);
   return { count: map.size, bytes, ms: Date.now() - startedAt };
}

function storedPayloadVersion(raw) {
   if (!raw) return 0;
   try {
      const parsed = JSON.parse(raw);
      return parsed && Number.isFinite(Number(parsed.v)) ? Number(parsed.v) : 0;
   } catch {
      return 0;
   }
}

function scoreboardParticipants(objectiveName) {
   try {
      const objective = world.scoreboard?.getObjective(objectiveName);
      if (!objective) return null;
      const participants = objective.getParticipants();
      return participants ? participants.length : 0;
   } catch {
      return null;
   }
}

export function buildDbReport() {
   const lines = [];
   let tick = 0;
   try {
      tick = system.currentTick;
   } catch {}

   lines.push('[DB] gauge @ tick ' + tick + ' (read-only)');

   const playerStored = readStored(PLAYER_STATS_KEY);
   // A clean store already matches what was written, so skip the full
   // stringify on the main thread; only a dirty store needs measuring.
   const playerMem = !statsDirty && playerStored.bytes > 0 ? { count: playerStats.size, bytes: playerStored.bytes, ms: -1 } : memoryStats(playerStats, true);
   const playerEntries = storedEntryCount(playerStored.raw, 'players');
   const playerVersion = storedPayloadVersion(playerStored.raw);
   lines.push(
      `[DB] ${PLAYER_STATS_KEY} stored=${formatBytes(playerStored.bytes)}B entries=${playerEntries} v=${playerVersion}` +
         ` memory=${formatBytes(playerMem.bytes)}B serialize=${formatSerialize(playerMem)} dirty=${statsDirty ? 'true' : 'false'}` +
         ` (${percentOfLimit(playerStored.bytes)} of ${formatBytes(DP_SIZE_LIMIT)}B)`,
   );

   const teamStored = readStored(TEAM_STATS_KEY);
   const teamMem = !statsDirty && teamStored.bytes > 0 ? { count: teamStats.size, bytes: teamStored.bytes, ms: -1 } : memoryStats(teamStats, false);
   const teamEntries = storedEntryCount(teamStored.raw);
   lines.push(
      `[DB] ${TEAM_STATS_KEY} stored=${formatBytes(teamStored.bytes)}B entries=${teamEntries}` +
         ` memory=${formatBytes(teamMem.bytes)}B serialize=${formatSerialize(teamMem)} dirty=${statsDirty ? 'true' : 'false'}` +
         ` (${percentOfLimit(teamStored.bytes)} of ${formatBytes(DP_SIZE_LIMIT)}B)`,
   );

   let rank = { storedBytes: 0, players: 0, teams: 0, version: 0, dirty: false };
   try {
      rank = getRankSnapshot();
   } catch {}
   lines.push(
      `[DB] uhc_ranks stored=${formatBytes(rank.storedBytes)}B players=${rank.players} teams=${rank.teams}` +
         ` v=${rank.version} dirty=${rank.dirty ? 'true' : 'false'} (${percentOfLimit(rank.storedBytes)} of ${formatBytes(DP_SIZE_LIMIT)}B)`,
   );

   for (let i = 0; i < SCOREBOARD_OBJECTIVES.length; i++) {
      const name = SCOREBOARD_OBJECTIVES[i];
      const count = scoreboardParticipants(name);
      lines.push(`[DB] scoreboard ${name} participants=${count === null ? 'n/a' : formatBytes(count)}`);
   }

   let online = 0;
   try {
      online = world.getPlayers().length;
   } catch {}
   lines.push(`[DB] per-player uhcrun:team online=${online} cached=${playerTeamCache.size}`);

   return lines;
}
