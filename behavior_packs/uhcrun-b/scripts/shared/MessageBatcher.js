import { system, world } from '@minecraft/server';
import { warnSlowTick } from './Debug.js';
import { OpQueue } from './OpQueue.js';
import { logError, nowMs, safeTask } from './Util.js';

const messageQueue = new OpQueue();
let flushTask = null;
const seenMessages = new Set();
const MAX_BATCH_SIZE = 10;

export function enqueueBroadcast(msg) {
   if (!msg || typeof msg !== 'string') return;
   if (msg.length === 0) return;
   if (seenMessages.has(msg)) return;
   seenMessages.add(msg);
   messageQueue.push(msg);
   scheduleFlush();
}

function scheduleFlush() {
   if (flushTask !== null) return;
   try {
      flushTask = system.run(safeTask('MessageBatcher', doFlush));
   } catch (error) {
      flushTask = null;
      logError('MessageBatcher', 'Failed to schedule flush', error);
   }
}

function doFlush() {
   flushTask = null;
   if (messageQueue.length === 0) {
      seenMessages.clear();
      return;
   }

   const batch = messageQueue.take(MAX_BATCH_SIZE);
   const startedAt = nowMs();

   try {
      for (let i = 0; i < batch.length; i++) {
         world.sendMessage(batch[i]);
      }
   } catch (error) {
      logError('MessageBatcher', 'Failed to flush message batch', error);
   }

   warnSlowTick('Batcher', nowMs() - startedAt);

   if (messageQueue.length > 0) {
      scheduleFlush();
      return;
   }

   // Keep the dedupe set while ops are still queued, like the player-op path:
   // a message waiting for the next tick must still block a duplicate enqueue.
   seenMessages.clear();
}

const playerOpQueue = new OpQueue();
let playerFlushTask = null;

// Per-tick work is limited by player calls, not by how many ops are queued:
// with 54 players one broadcast is 54 calls, but a single-player message is 1,
// so the same budget drains many small ops in one tick. 432 = 8 ops x 54
// players, the old worst case, so a full-server burst costs no more than before.
const TICK_TARGET_BUDGET = 432;
const MAX_PLAYER_OPS = 16;

// Two players (or two teams) can get the same text in the same tick. The dedupe
// key must include the recipients, otherwise the second message is dropped.
function targetSignature(targets) {
   const first = targets[0];
   return `${targets.length}:${first?.id ?? first?.name ?? ''}`;
}

export function enqueuePlayerBroadcast(targets, payload) {
   if (!payload || !targets || targets.length === 0) return;
   const { message, title, subtitle, sound, soundOptions } = payload;
   if (!message && !title && !subtitle && !sound) return;

   const dedupKey = `${message ?? ''}|${title ?? ''}|${subtitle ?? ''}|${sound ?? ''}|${targetSignature(targets)}`;
   if (seenPlayerOps.has(dedupKey)) return;
   seenPlayerOps.add(dedupKey);

   playerOpQueue.push({ targets, message, title, subtitle, sound, soundOptions });
   schedulePlayerFlush();
}

const seenPlayerOps = new Set();
const titleConfig = Object.freeze({ stayDuration: 200, fadeInDuration: 10, fadeOutDuration: 20 });
const soundConfig = Object.freeze({ volume: 0.8, pitch: 1 });

function schedulePlayerFlush() {
   if (playerFlushTask !== null) return;
   try {
      playerFlushTask = system.run(safeTask('PlayerBcast', doPlayerFlush));
   } catch (error) {
      playerFlushTask = null;
      logError('PlayerBcast', 'Failed to schedule flush', error);
   }
}

function doPlayerFlush() {
   playerFlushTask = null;
   const startedAt = nowMs();

   let calls = 0;
   let opCount = 0;
   while (playerOpQueue.length > 0 && calls < TICK_TARGET_BUDGET && opCount < MAX_PLAYER_OPS) {
      const { targets, message, title, subtitle, sound, soundOptions } = playerOpQueue.shift();
      calls += targets.length;
      opCount++;
      const hasMessage = typeof message === 'string';
      const hasTitle = typeof title === 'string' || typeof subtitle === 'string';
      const hasSound = typeof sound === 'string';
      if (!hasMessage && !hasTitle && !hasSound) continue;

      let titleOptions;
      if (hasTitle) {
         titleOptions = {
            stayDuration: titleConfig.stayDuration,
            fadeInDuration: titleConfig.fadeInDuration,
            fadeOutDuration: titleConfig.fadeOutDuration,
            subtitle: typeof subtitle === 'string' ? subtitle : '',
         };
      }

      const finalSoundOptions = soundOptions ?? soundConfig;

      const { location: _loc, ...soundOptsNoLoc } = finalSoundOptions;
      const playerSoundOpts = _loc !== undefined ? soundOptsNoLoc : finalSoundOptions;

      const tLen = targets.length;
      for (let ti = 0; ti < tLen; ti++) {
         const player = targets[ti];
         if (!player?.isValid) continue;
         try {
            if (hasMessage) player.sendMessage(message);
            if (hasTitle) player.onScreenDisplay.setTitle(typeof title === 'string' ? title : '', titleOptions);
            if (hasSound) player.playSound(sound, playerSoundOpts);
         } catch (error) {
            logError('PlayerBcast', 'Per-player broadcast failed', error);
         }
      }
   }

   if (playerOpQueue.length > 0) {
      schedulePlayerFlush();
      return;
   }

   warnSlowTick('PlayerBcast', nowMs() - startedAt);

   // Only clear the dedupe set once the queue is empty. Ops left queued for
   // the next tick must still block a duplicate enqueue.
   seenPlayerOps.clear();
}

const actionBarQueue = new OpQueue();
let abFlushTask = null;
const MAX_AB_OPS = 16;
const seenActionBars = new Set();

export function enqueuePlayerActionBar(targets, message) {
   if (!message || !targets || targets.length === 0) return;
   const dedupKey = `${message}|${targetSignature(targets)}`;
   if (seenActionBars.has(dedupKey)) return;
   seenActionBars.add(dedupKey);

   actionBarQueue.push({ targets, message });
   scheduleABFlush();
}

function scheduleABFlush() {
   if (abFlushTask !== null) return;
   try {
      abFlushTask = system.run(safeTask('PlayerAB', doABFlush));
   } catch (error) {
      abFlushTask = null;
      logError('PlayerAB', 'Failed to schedule flush', error);
   }
}

function doABFlush() {
   abFlushTask = null;
   const startedAt = nowMs();

   let calls = 0;
   let opCount = 0;
   while (actionBarQueue.length > 0 && calls < TICK_TARGET_BUDGET && opCount < MAX_AB_OPS) {
      const { targets, message } = actionBarQueue.shift();
      const tLen = targets.length;
      calls += tLen;
      opCount++;
      for (let ti = 0; ti < tLen; ti++) {
         const player = targets[ti];
         if (!player?.isValid) continue;
         try {
            player.onScreenDisplay.setActionBar(message);
         } catch (error) {
            logError('PlayerAB', 'Action bar set failed', error);
         }
      }
   }

   warnSlowTick('ActionBar', nowMs() - startedAt);

   if (actionBarQueue.length > 0) {
      scheduleABFlush();
      return;
   }

   // Same rule as doPlayerFlush: an op left queued for the next tick must keep
   // blocking a duplicate enqueue of the same text.
   seenActionBars.clear();
}

function resolveTargets(player) {
   if (Array.isArray(player)) {
      const result = [];
      for (let ri = 0; ri < player.length; ri++) {
         if (player[ri]?.isValid) result.push(player[ri]);
      }
      return result;
   }
   return player?.isValid ? [player] : [];
}

export function enqueuePlayerMessage(player, msg) {
   if (!msg) return;
   const targets = resolveTargets(player);
   if (targets.length === 0) return;
   enqueuePlayerBroadcast(targets, { message: msg });
}

export function enqueuePlayerSound(player, sound, soundOptions) {
   if (!sound) return;
   const targets = resolveTargets(player);
   if (targets.length === 0) return;
   enqueuePlayerBroadcast(targets, { sound, soundOptions });
}

export function enqueuePlayerTitle(player, title, subtitle) {
   if (!title && !subtitle) return;
   const targets = resolveTargets(player);
   if (targets.length === 0) return;
   enqueuePlayerBroadcast(targets, { title, subtitle });
}

export function enqueuePlayerSetActionBar(player, msg) {
   if (!msg) return;
   const targets = resolveTargets(player);
   if (targets.length === 0) return;
   enqueuePlayerActionBar(targets, msg);
}

const dimensionSoundQueue = new OpQueue();
let dsFlushTask = null;
const MAX_DS_OPS = 6;

export function enqueueDimensionSound(dimension, sound, location) {
   if (!dimension || !sound || !location) return;
   dimensionSoundQueue.push({ dimension, sound, location });
   scheduleDSFlush();
}

function scheduleDSFlush() {
   if (dsFlushTask !== null) return;
   try {
      dsFlushTask = system.run(safeTask('DimSound', doDSFlush));
   } catch (error) {
      dsFlushTask = null;
      logError('DimSound', 'Failed to schedule flush', error);
   }
}

function doDSFlush() {
   dsFlushTask = null;
   const ops = dimensionSoundQueue.take(MAX_DS_OPS);
   for (let oi = 0; oi < ops.length; oi++) {
      const { dimension, sound, location } = ops[oi];
      try {
         dimension.playSound(sound, location);
      } catch (error) {
         logError('DimSound', 'Dimension playSound failed', error);
      }
   }
   if (dimensionSoundQueue.length > 0) scheduleDSFlush();
}

// Test helper: drop everything queued and cancel the pending flushes, so a
// test starts with empty queues and no timer from an earlier test. The game
// does not call this.
export function clearQueues() {
   messageQueue.clear();
   playerOpQueue.clear();
   actionBarQueue.clear();
   dimensionSoundQueue.clear();
   seenMessages.clear();
   seenPlayerOps.clear();
   seenActionBars.clear();

   const tasks = [flushTask, playerFlushTask, abFlushTask, dsFlushTask];
   for (let i = 0; i < tasks.length; i++) {
      if (tasks[i] !== null) system.clearRun(tasks[i]);
   }
   flushTask = null;
   playerFlushTask = null;
   abFlushTask = null;
   dsFlushTask = null;
}
