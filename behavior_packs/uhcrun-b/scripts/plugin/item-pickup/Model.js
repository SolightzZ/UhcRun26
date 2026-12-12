import { OpQueue } from '../../shared/OpQueue.js';

class Model {
    SMELT = Object.freeze({
        'minecraft:raw_iron': 'minecraft:iron_ingot',
        'minecraft:raw_gold': 'minecraft:gold_ingot',
        'minecraft:raw_copper': 'minecraft:copper_ingot',
    });

    SMELT_TYPES = new Set(Object.keys(this.SMELT));

    PENDING_MAX = 32;
    pendingList = new OpQueue();
    flushScheduled = false;
}

export default new Model();
