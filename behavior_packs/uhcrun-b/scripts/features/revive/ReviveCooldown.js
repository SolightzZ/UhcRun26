import { REVIVE_MSG } from '../../constants/game.js';
import { dynamicToast, TEX_CANCEL } from '../../shared/Util.js';
import { enqueuePlayerSound } from '../../shared/MessageBatcher.js';
import { reviveCooldown } from './State_Revive.js';

// Tell the reviver how long they must wait. Returns true while the cooldown runs.
export function notifyReviverCooldown(reviver, playSound = false) {
   if (!reviver?.id) return false;

   const remaining = reviveCooldown.remaining(reviver.id);

   if (remaining <= 0) {
      reviveCooldown.clear(reviver.id);
      return false;
   }

   const seconds = Math.ceil(remaining / 20);

   reviver.sendMessage(dynamicToast(REVIVE_MSG.cooldown(seconds), TEX_CANCEL));

   if (playSound) enqueuePlayerSound(reviver, 'note.bassattack');

   return true;
}
