import { ItemComponentTypes } from '@minecraft/server';
import { logError } from '../ErrorHandler.js';
import { enqueuePlayerSound } from '../MessageBatcher.js';

// Read the item in the player's main hand. Every plugin that looks at the
// held item (axe, auto-smelt, enchant) goes through this one function.
export function getHeldItem(container, player) {
   if (!container || !player?.isValid) return undefined;
   try {
      return container.getItem(player.selectedSlotIndex);
   } catch (error) {
      logError('HeldItem', 'Failed to read held item', error);
      return undefined;
   }
}

// Damage the item in the player's hand by `amount`.
// Returns true while the item is still usable, false when it broke or was
// replaced. This is the one place that applies tool wear (axe plugin,
// fishing-hook plugin).
//
// options:
//   typeId             only wear this item id (optional)
//   breakSound         sound played when the item breaks (default 'random.break')
//   breakSoundOptions  options passed to the sound
//   logTag             tag used in the error log
export function wearHeldItem(container, player, amount, options = {}) {
   const { typeId, breakSound = 'random.break', breakSoundOptions, logTag = 'HeldItem' } = options;
   if (!container || !player?.isValid || !(amount > 0)) return false;

   const slot = player.selectedSlotIndex;

   try {
      const item = container.getItem(slot);
      if (!item) return false;
      if (typeId && item.typeId !== typeId) return false;
      // Switched slots between the read and the write: leave the item alone.
      if (player.selectedSlotIndex !== slot) return false;

      const durability = item.getComponent(ItemComponentTypes.Durability);
      if (!durability) return true;

      const previous = durability.damage;
      const damage = Math.min(previous + amount, durability.maxDurability);
      durability.damage = damage;

      if (damage >= durability.maxDurability) {
         container.setItem(slot, undefined);
         enqueuePlayerSound(player, breakSound, breakSoundOptions);
         return false;
      }

      if (damage !== previous) container.setItem(slot, item);
      return true;
   } catch (error) {
      logError(logTag, 'Failed to wear held item', error);
      return false;
   }
}
