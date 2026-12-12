import { system } from '@minecraft/server';
import { enqueuePlayerSound } from '../../shared/MessageBatcher.js';
import model from './Model.js';

class Service {
   isDoorLike = (typeId) => {
      const cached = model.doorLikeCache.get(typeId);
      if (cached !== undefined) return cached;

      const result = model.DOOR_REGEX.test(typeId);
      model.doorLikeCache.set(typeId, result);
      return result;
   };

   handleEnderChest = (event, player) => {
      event.cancel = true;
      if (!player?.isValid) return;

      const dir = player.getViewDirection();
      const kbX = -dir.x * 2;
      const kbZ = -dir.z * 2;

      system.run(() => {
         if (!player?.isValid) return;
         player.applyKnockback({ x: kbX, z: kbZ }, 0.5);
         enqueuePlayerSound(player, model.soundCycle.next());
      });
   };
}

export default new Service();
