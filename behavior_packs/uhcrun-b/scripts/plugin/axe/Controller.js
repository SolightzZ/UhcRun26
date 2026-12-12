import { system } from '@minecraft/server';
import { safeTask } from '../../shared/Util.js';
import model from './Model.js';
import service from './Service.js';

system.run(safeTask('axe', () => {
   model.getAir();
}));

class Controller {
   onPlayerBreakBlock = (ev) => {
      service.onPlayerBreakBlock(ev);
   };

   onPlayerLeave = ({ playerId }) => {
      model.playerJobCount.delete(playerId);
      model.lastEnqueueTick.delete(playerId);
   };
}

export default new Controller();
