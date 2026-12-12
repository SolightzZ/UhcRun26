import { buildDbReport } from '../features/stats/DbGauge.js';
import { isDebugEnabled } from '../shared/Debug.js';
import { logError } from '../shared/Util.js';

// Read-only: prints stored DP sizes, entry counts, scoreboard participant
// counts, and what a save would cost right now. No confirm dialog on purpose —
// it is cheap and changes nothing.
export function uhcDb(source) {
   try {
      const lines = buildDbReport();
      const canSend = source?.isValid && typeof source.sendMessage === 'function';
      if (!canSend) return;

      for (let i = 0; i < lines.length; i++) {
         source.sendMessage(lines[i]);
         // The log copy is for reading the report after the fact, so it stays
         // behind the debug switch.
         if (isDebugEnabled()) console.warn(lines[i]);
      }
   } catch (error) {
      logError('Command', 'addon:db failed', error);
      if (source?.isValid && typeof source.sendMessage === 'function') {
         source.sendMessage('§c[DB] gauge failed: ' + (error?.message ?? error));
      }
   }
}
