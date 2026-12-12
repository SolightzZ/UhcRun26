import { system } from '@minecraft/server';
import { logError } from './ErrorHandler.js';

// Runs `step(player)` for a player list across several ticks, so a long list
// never blocks one tick (watchdog safety). One owner for this pattern: the
// command paths (commands/playerUtil.js) and the match setup/reset paths all
// call it instead of writing their own interval loop.
function runOnDone(onDone, logTag) {
   if (typeof onDone !== 'function') return;
   try {
      onDone();
   } catch (error) {
      logError(logTag, 'onDone error', error);
   }
}

export function batchPlayers(players, step, { batchSize = 1, intervalTicks = 1, onDone, logTag = 'batch' } = {}) {
   const list = players ?? [];
   if (list.length === 0) {
      runOnDone(onDone, logTag);
      return;
   }

   const size = Math.max(1, Math.floor(batchSize) || 1);
   let index = 0;

   const task = system.runInterval(() => {
      const end = Math.min(index + size, list.length);
      for (; index < end; index++) {
         const target = list[index];
         if (!target?.isValid) continue;
         try {
            step(target);
         } catch (error) {
            logError(logTag, 'step error for player', error);
         }
      }

      if (index >= list.length) {
         system.clearRun(task);
         runOnDone(onDone, logTag);
      }
   }, intervalTicks);
}
