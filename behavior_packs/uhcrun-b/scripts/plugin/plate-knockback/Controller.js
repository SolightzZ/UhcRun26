import { enqueueDimensionSound } from '../../shared/MessageBatcher.js';
import { KB, applyKnockbackFromView } from '../../shared/Util.js';
import model from './Model.js';

class Controller {
    onPressurePlatePush = ({ block, source: player }) => {
      if (!block?.isValid || !model.PLATE_TYPES.has(block.typeId)) return;
      if (!player?.isValid) return;

      applyKnockbackFromView(player, player, model.PLATE.horizontal, model.PLATE.vertical, KB.maxHorizontal);
      enqueueDimensionSound(block.dimension, model.soundCycle.next(), player.location);
   };
}

export default new Controller();
