import { system, world } from '@minecraft/server';
import { fitsUtf8ByteLimit, logError, logWarn, utf8ByteLength } from '../../shared/Util.js';
import { resolveParticipantName } from '../stats/StatsManager.js';
import { TEAM_LOOKUP } from '../team/State_Team.js';
import { calcKD, calcPlacementPoints } from './RankTiers.js';

const RANK_KEY = 'uhc_ranks';
// Payload schema version. v0 = the original `{ players, teams }` shape, which
// stays readable: loading a v0 blob upgrades it in place, so the next save
// writes v1. Bump this only with a migration in loadRankData().
export const RANK_SCHEMA_VERSION = 1;
let _rankData = null;
let _loadedVersion = 0;
let _dirty = false;

function createEmptyData() {
   return { v: RANK_SCHEMA_VERSION, players: {}, teams: {} };
}

function sanitizePlayerEntry(entry) {
   if (!entry || typeof entry !== 'object') {
      return { name: '', kills: 0, deaths: 0, wins: 0, games: 0, survivedLast: 0 };
   }
   return {
      name: String(entry.name ?? ''),
      kills: Number(entry.kills) || 0,
      deaths: Number(entry.deaths) || 0,
      wins: Number(entry.wins) || 0,
      games: Number(entry.games) || 0,
      survivedLast: Number(entry.survivedLast) || 0,
   };
}

function sanitizeTeamEntry(entry) {
   if (!entry || typeof entry !== 'object') {
      return { points: 0, placements: {}, games: 0 };
   }
   return {
      points: Number(entry.points) || 0,
      placements: entry.placements && typeof entry.placements === 'object' && !Array.isArray(entry.placements) ? entry.placements : {},
      games: Number(entry.games) || 0,
   };
}

function loadRankData() {
   if (_rankData) return _rankData;

   try {
      const raw = world.getDynamicProperty(RANK_KEY);
      if (typeof raw !== 'string' || raw.length === 0) {
         _rankData = createEmptyData();
         return _rankData;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
         _rankData = createEmptyData();
         return _rankData;
      }
      _rankData = parsed;
      _loadedVersion = Number.isFinite(Number(parsed.v)) ? Number(parsed.v) : 0;
      _rankData.v = RANK_SCHEMA_VERSION;
      if (!_rankData.players) _rankData.players = {};
      if (!_rankData.teams) _rankData.teams = {};
      const playerKeys = Object.keys(_rankData.players);
      for (let i = 0; i < playerKeys.length; i++) {
         const id = playerKeys[i];
         _rankData.players[id] = sanitizePlayerEntry(_rankData.players[id]);
         _rankData.players[id].name = _rankData.players[id].name || id;
      }
      const teamKeys = Object.keys(_rankData.teams);
      for (let i = 0; i < teamKeys.length; i++) {
         const id = teamKeys[i];
         _rankData.teams[id] = sanitizeTeamEntry(_rankData.teams[id]);
      }
      return _rankData;
   } catch (error) {
      logError('RankData', 'Failed to load rank data', error);
      _rankData = createEmptyData();
      return _rankData;
   }
}

const MAX_RANK_SIZE = 900000;

function saveRankData(data) {
   if (!data) return;
   try {
      data.v = RANK_SCHEMA_VERSION;
      const raw = JSON.stringify(data);
      if (!fitsUtf8ByteLimit(raw, MAX_RANK_SIZE)) {
         logWarn('RankData', `Rank data exceeds ${MAX_RANK_SIZE}B, skipping save`);
         return;
      }
      world.setDynamicProperty(RANK_KEY, raw);
      _loadedVersion = RANK_SCHEMA_VERSION;
      _dirty = false;
   } catch (error) {
      logError('RankData', 'Failed to save rank data', error);
   }
}

// Rank data used to be written only at match end (plus whenever a read-only UI
// happened to open). A crash mid-match lost every rank change, so writes are
// debounced here instead and the end-of-match flush still forces one.
const RANK_SAVE_DELAY_TICKS = 600;
let _saveTask = null;

// Rank menus rebuild these lists on every open. The derived lists (sorted from
// the in-memory blob) are cached until markDirty() bumps the revision; the
// scoreboard-backed lists get a short TTL because scoring happens outside this
// module.
const SCORE_CACHE_TTL = 20;
const _derivedCache = new Map();
const _scoreCache = new Map();
let _revision = 0;

function getDerived(key, build) {
   const cached = _derivedCache.get(key);
   if (cached && cached.revision === _revision) return cached.value;
   const value = build();
   _derivedCache.set(key, { revision: _revision, value });
   return value;
}

function getScoreCached(key, build) {
   const now = system.currentTick;
   const cached = _scoreCache.get(key);
   if (cached && cached.revision === _revision && now - cached.tick < SCORE_CACHE_TTL) {
      return cached.value;
   }
   const value = build();
   _scoreCache.set(key, { tick: now, revision: _revision, value });
   return value;
}

function markDirty() {
   _dirty = true;
   _revision++;
   if (_saveTask !== null) return;
   try {
      _saveTask = system.runTimeout(() => {
         _saveTask = null;
         flushIfDirty();
      }, RANK_SAVE_DELAY_TICKS);
   } catch (error) {
      logError('RankData', 'Failed to schedule rank save', error);
   }
}

export function flushIfDirty() {
   if (_saveTask !== null) {
      try {
         system.clearRun(_saveTask);
      } catch {}
      _saveTask = null;
   }
   if (_dirty && _rankData) {
      saveRankData(_rankData);
   }
}

// Read-only view for the DB gauge (features/stats/DbGauge.js). Loads the blob
// lazily on first call but never marks it dirty or writes it back.
export function getRankSnapshot() {
   const data = loadRankData();
   const raw = world.getDynamicProperty(RANK_KEY);
   return {
      storedBytes: typeof raw === 'string' && raw.length > 0 ? utf8ByteLength(raw) : 0,
      players: Object.keys(data.players).length,
      teams: Object.keys(data.teams).length,
      version: _loadedVersion,
      dirty: _dirty,
   };
}

export function mergePlayerStats(name, { kills = 0, deaths = 0, teamId = null } = {}) {
   const data = loadRankData();
   if (!data.players[name]) {
      data.players[name] = sanitizePlayerEntry({ name, kills: 0, deaths: 0, wins: 0, games: 0, survivedLast: 0 });
   }
   const p = data.players[name];
   p.kills += kills;
   p.deaths += deaths;
   if (teamId) p.teamId = teamId;
   markDirty();
}

export function recordPlacement(teamId, placement) {
   if (!teamId || placement <= 0) return;
   const data = loadRankData();
   if (!data.teams[teamId]) {
      data.teams[teamId] = { points: 0, placements: {}, games: 0 };
   }
   const t = data.teams[teamId];
   const pKey = String(placement);
   t.placements[pKey] = (t.placements[pKey] || 0) + 1;
   t.points += calcPlacementPoints(placement);
   markDirty();
}

export function recordGamesPlayed(playerNames) {
   if (!playerNames?.length) return;
   const data = loadRankData();
   const teamsIncremented = new Set();
   for (let i = 0, len = playerNames.length; i < len; i++) {
      const name = playerNames[i];
      if (!data.players[name]) {
         data.players[name] = sanitizePlayerEntry({ name, kills: 0, deaths: 0, wins: 0, games: 0, survivedLast: 0 });
      }
      data.players[name].games++;
      const teamId = data.players[name].teamId;
      if (teamId && !teamsIncremented.has(teamId)) {
         teamsIncremented.add(teamId);
         if (!data.teams[teamId]) {
            data.teams[teamId] = { points: 0, placements: {}, games: 0 };
         }
         data.teams[teamId].games++;
      }
   }
   markDirty();
}

export function recordSurvivedLast(playerName) {
   if (!playerName) return;
   const data = loadRankData();
   if (!data.players[playerName]) {
      data.players[playerName] = sanitizePlayerEntry({ name: playerName, kills: 0, deaths: 0, wins: 0, games: 0, survivedLast: 0 });
   }
   data.players[playerName].survivedLast++;
   markDirty();
}

export function recordWin(teamId, playerNames) {
   recordPlacement(teamId, 1);
   const data = loadRankData();
   for (let i = 0, len = playerNames.length; i < len; i++) {
      const name = playerNames[i];
      if (!data.players[name]) {
         data.players[name] = sanitizePlayerEntry({ name, kills: 0, deaths: 0, wins: 0, games: 0, survivedLast: 0 });
      }
      data.players[name].wins++;
   }
   markDirty();
}

export function getAllPlayersSorted() {
   return getDerived('players', () => {
      const data = loadRankData();
      const entries = Object.entries(data.players);
      const result = entries.map(([name, p]) => ({
         name: p.name || name,
         kills: p.kills || 0,
         deaths: p.deaths || 0,
         wins: p.wins || 0,
         games: p.games || 0,
         survivedLast: p.survivedLast || 0,
         kd: calcKD(p.kills || 0, p.deaths || 0),
      }));
      result.sort((a, b) => b.kd - a.kd);
      return result;
   });
}

export function getTeamsSorted() {
   return getDerived('teams', () => {
      const data = loadRankData();
      const entries = Object.entries(data.teams);
      const result = entries.map(([id, t]) => ({
         id,
         points: t.points || 0,
         placements: t.placements || {},
         games: t.games || 0,
      }));
      result.sort((a, b) => b.points - a.points);
      return result;
   });
}

export function getTeamKillStats() {
   return getScoreCached('teamKills', () => {
      try {
         const teamKillObj = world.scoreboard?.getObjective('uhc_teamkills');
         if (!teamKillObj) return [];

         const result = [];
         const killParticipants = teamKillObj.getParticipants();
         for (let i = 0; i < killParticipants.length; i++) {
            const participant = killParticipants[i];
            const name = resolveParticipantName(participant);
            const kills = teamKillObj.getScore(participant);
            if (name && kills > 0) {
               result.push({ name, kills });
            }
         }
         result.sort((a, b) => b.kills - a.kills);
         return result;
      } catch (error) {
         logError('RankData', 'getTeamKillStats failed', error);
         return [];
      }
   });
}

export function getPlayerKillStats() {
   return getScoreCached('playerKills', () => {
      try {
         const killsObj = world.scoreboard?.getObjective('uhc_kills');
         if (!killsObj) return [];

         const result = [];
         const rankData = loadRankData();
         const killParticipants = killsObj.getParticipants();
         for (let i = 0; i < killParticipants.length; i++) {
            const participant = killParticipants[i];
            const name = resolveParticipantName(participant);
            const kills = killsObj.getScore(participant);
            if (name && kills > 0) {
               const p = rankData.players[name];
               const teamId = p?.teamId ?? null;
               const teamInfo = teamId ? TEAM_LOOKUP.get(teamId) : null;
               result.push({
                  name,
                  kills,
                  teamLabel: teamInfo ? teamInfo.color + teamInfo.name : null,
               });
            }
         }
         result.sort((a, b) => b.kills - a.kills);
         return result;
      } catch (error) {
         logError('RankData', 'getPlayerKillStats failed', error);
         return [];
      }
   });
}

export function getPlayerDeathStats() {
   return getScoreCached('playerDeaths', () => {
      try {
         const deathsObj = world.scoreboard?.getObjective('uhc_deaths');
         if (!deathsObj) return [];

         const result = [];
         const rankData = loadRankData();
         const deathParticipants = deathsObj.getParticipants();
         for (let i = 0; i < deathParticipants.length; i++) {
            const participant = deathParticipants[i];
            const name = resolveParticipantName(participant);
            const deaths = deathsObj.getScore(participant);
            if (name && deaths > 0) {
               const p = rankData.players[name];
               const teamId = p?.teamId ?? null;
               const teamInfo = teamId ? TEAM_LOOKUP.get(teamId) : null;
               result.push({
                  name,
                  deaths,
                  teamLabel: teamInfo ? teamInfo.color + teamInfo.name : null,
               });
            }
         }
         result.sort((a, b) => b.deaths - a.deaths);
         return result;
      } catch (error) {
         logError('RankData', 'getPlayerDeathStats failed', error);
         return [];
      }
   });
}
