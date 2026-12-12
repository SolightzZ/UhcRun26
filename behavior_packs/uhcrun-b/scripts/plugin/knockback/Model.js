import { Cooldown } from '../../shared/components/Cooldown.js';
import { LRUMap } from '../../shared/LRUMap.js';

class Model {
   PLAYER = 'minecraft:player';
   KB_WINDOW_TICKS = 2;
   kbThrottle = new LRUMap(200, 100);
   cooldown = new Cooldown(this.KB_WINDOW_TICKS, this.kbThrottle);
}

export default new Model();
