import { GameMode, world } from '@minecraft/server';
import { handleAsync, logError, UhcError } from './ErrorHandler.js';

// Error helpers live in shared/ErrorHandler.js. Re-export here so existing
// imports from Util.js keep working.
export {
   assert,
   describeError,
   handleAsync,
   isUhcError,
   logError,
   logWarn,
   propagate,
   rethrow,
   safeTask,
   toError,
   tryAsync,
   tryCatch,
   UhcError,
} from './ErrorHandler.js';

export const COMPASS_ITEM = 'minecraft:compass';
export const SND_BASS = 'note.bassattack';
export const SND_PLING = 'note.pling';
export const TEX_CANCEL = 'textures/ui/wysiwyg_reset.png';
export const TEX_HEART = 'textures/ui/heart_new';
export const TEX_BARRIER = 'textures/blocks/barrier';

// One clock for every timing path. performance.now() gives fractions of a
// millisecond; Date.now() (whole milliseconds) is the fallback when the engine
// does not provide it.
export function nowMs() {
   if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now();
   return Date.now();
}

let _overworld = null;
export function getOverworld() {
   if (_overworld) return _overworld;
   try {
      _overworld = world.getDimension('overworld');
      return _overworld;
   } catch (error) {
      // Not ready yet (early execution): log, then let the error propagate.
      logError('Util', 'getOverworld failed', error);
      throw new UhcError('Overworld is not available yet', 'DIMENSION_NOT_READY', error);
   }
}
export function getSafeDimension(player) {
   return player.dimension ?? getOverworld();
}

export const KB = Object.freeze({
   horizontal: 0.18,
   vertical: 0.32,
   maxHorizontal: 1.2,
});

function clamp(v, max) {
   return v > max ? max : v < -max ? -max : v;
}

export function normalizeXZ(x, z) {
   const len = Math.hypot(x, z) || 1;
   return { nx: x / len, nz: z / len, len };
}

export function applyKnockbackXZ(entity, nx, nz, horizontal, vertical, maxHorizontal = KB.maxHorizontal) {
   if (!entity?.isValid) return;
   try {
      entity.applyKnockback({ x: clamp(nx * horizontal, maxHorizontal), z: clamp(nz * horizontal, maxHorizontal) }, vertical);
   } catch (error) {
      logError('Util', 'Failed to apply knockback', error);
   }
}

// Push an entity away from the direction `source` is looking.
export function applyKnockbackFromView(entity, source, horizontal, vertical, maxHorizontal = KB.maxHorizontal) {
   const dir = source?.getViewDirection?.();
   if (!dir) return;
   const { nx, nz } = normalizeXZ(dir.x, dir.z);
   applyKnockbackXZ(entity, nx, nz, horizontal, vertical, maxHorizontal);
}

export function applyKnockbackFromDelta(entity, fromX, fromZ, toX, toZ, horizontal, vertical, maxHorizontal = KB.maxHorizontal) {
   const { nx, nz } = normalizeXZ(toX - fromX, toZ - fromZ);
   applyKnockbackXZ(entity, nx, nz, horizontal, vertical, maxHorizontal);
}

export function utf8ByteLength(str) {
   let len = 0;
   for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code < 0x80) len += 1;
      else if (code < 0x800) len += 2;
      else if (code < 0xd800 || code > 0xdfff) len += 3;
      else {
         i++;
         len += 4;
      }
   }
   return len;
}

// Cheap guard for Dynamic Property size limits. One UTF-16 code unit encodes to
// at most 3 UTF-8 bytes (a surrogate pair is 2 units -> 4 bytes), so
// `str.length * 3` is a safe upper bound. Payloads that pass that check skip the
// O(n) exact count entirely; only near-limit payloads pay for it.
export function fitsUtf8ByteLimit(str, limit) {
   if (typeof str !== 'string') return true;
   if (str.length * 3 <= limit) return true;
   return utf8ByteLength(str) <= limit;
}

// Remove Bedrock colour codes (§ + one character) from a display name.
export function stripColors(text) {
   return typeof text === 'string' ? text.replace(/§./g, '') : '';
}

export function randomInt(min, max) {
   return (Math.random() * (max - min + 1) + min) | 0;
}

export function isValidEntity(entity) {
   try {
      return !!entity && entity.isValid;
   } catch (error) {
      logError('Util', 'isValidEntity check failed', error);
      return false;
   }
}

export function runEventHandlers(handlers, event) {
   for (let i = 0; i < handlers.length; i++) {
      try {
         const result = handlers[i](event);
         handleAsync(result, 'EventHandler', 'async handler rejected');
      } catch (error) {
         logError('EventHandler', 'handler ' + i + ' error', error);
      }
   }
}

const TOAST_PREFIX = '§N§O§T§I§F§I§C§A§T§I§O§N';
let _pad500 = null;
let _pad100 = null;

function padTo(text, total = 100) {
   const safe = text.length > total ? text.slice(0, total) : text;
   const rem = total - safe.length;
   if (total === 500) return safe + (_pad500 ?? (_pad500 = '\t'.repeat(500))).substring(0, rem);
   if (total === 100) return safe + (_pad100 ?? (_pad100 = '\t'.repeat(100))).substring(0, rem);
   return safe + '\t'.repeat(rem);
}

export function dynamicToast(msg = '', icon = '', bg = 'textures/ui/greyBorder') {
   return TOAST_PREFIX + padTo(msg, 500) + padTo(icon, 100) + padTo(bg, 100);
}

const locPool = [];
export function createLoc(x = 0, y = 0, z = 0) {
   let loc = locPool.pop();
   if (!loc) loc = {};
   loc.x = x;
   loc.y = y;
   loc.z = z;
   return loc;
}
export function freeLoc(loc) {
   if (loc && locPool.length < 32) locPool.push(loc);
}

export function createItemQueryOptions(x, y, z, maxDistance = 16) {
   return {
      type: 'minecraft:item',
      location: { x, y, z },
      maxDistance,
   };
}

export function setSurvival(player) {
   try {
      player.setGameMode(GameMode.Survival);
   } catch (error) {
      logError('Util', 'setSurvival failed', error);
   }
}

export function setAdventure(player) {
   try {
      player.setGameMode(GameMode.Adventure);
   } catch (error) {
      logError('Util', 'setAdventure failed', error);
   }
}

export function setSpectator(player) {
   try {
      player.setGameMode(GameMode.Spectator);
   } catch (error) {
      logError('Util', 'setSpectator failed', error);
   }
}
