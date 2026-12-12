import { system } from '@minecraft/server';
import { getPlayerInventoryContainer } from '../../features/cache/CacheManager.js';
import { wearHeldItem } from '../../shared/components/HeldItem.js';
import { enqueuePlayerSound } from '../../shared/MessageBatcher.js';
import model from './Model.js';
import service from './Service.js';

class Controller {
    applyRodDurabilityWear = (source) => {
      wearHeldItem(getPlayerInventoryContainer(source), source, 2, {
         typeId: 'minecraft:fishing_rod',
         logTag: 'Fishing',
      });
   };

    onProjectileHitEntity = (ev) => {
      const { projectile: proj, source } = ev;
      if (proj?.typeId !== model.HOOK_ID) return;
      if (!source?.isValid) return;

      const target = ev.getEntityHit()?.entity;
      if (!service.isValidPvP(target, source)) return;

      service.applyKnockback(target, source);

      this.applyRodDurabilityWear(source);

      enqueuePlayerSound(source, model.CAST_SOUND, model.SOUND_OPTS);

      system.run(() => {
         if (proj?.isValid) proj.remove();
      });
   };
}

export default new Controller();
