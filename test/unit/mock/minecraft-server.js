// Fake `@minecraft/server` for unit tests. The loader (test/unit/hooks.mjs)
// maps the bare specifier to this file, so every script sees one shared stub.
//
// The scheduler is manual: tests call `__test.advanceTicks(n)` to run
// system.run* callbacks, and `__test.emit*` to fire world events.

const timers = new Map();
const startupSubscribers = [];

let currentTick = 0;
let nextTimerId = 1;
let dimensionError = null;

function schedule(callback, delayTicks, repeating) {
   if (typeof callback !== 'function') {
      throw new TypeError('system callback must be a function');
   }
   const delay = Math.max(1, delayTicks | 0);
   const id = nextTimerId++;
   timers.set(id, { callback, dueAt: currentTick + delay, interval: repeating ? delay : 0 });
   return id;
}

function runDueTimers() {
   const due = [];
   timers.forEach((timer, id) => {
      if (timer.dueAt <= currentTick) due.push(id);
   });

   for (let i = 0; i < due.length; i++) {
      const timer = timers.get(due[i]);
      if (!timer) continue;
      if (timer.interval > 0) {
         timer.dueAt += timer.interval;
      } else {
         timers.delete(due[i]);
      }
      timer.callback();
   }
}

const eventSignals = { afterEvents: new Map(), beforeEvents: new Map(), systemAfter: new Map() };

function eventBus(kind) {
   return new Proxy(
      {},
      {
         get(_target, prop) {
            if (typeof prop !== 'string') return undefined;
            const map = eventSignals[kind];
            if (!map.has(prop)) {
               const handlers = [];
               map.set(prop, {
                  handlers,
                  subscribe(callback) {
                     handlers.push(callback);
                     return callback;
                  },
                  unsubscribe(callback) {
                     const index = handlers.indexOf(callback);
                     if (index >= 0) handlers.splice(index, 1);
                  },
               });
            }
            return map.get(prop);
         },
      },
   );
}

export const system = {
   get currentTick() {
      return currentTick;
   },
   run(callback) {
      return schedule(callback, 1, false);
   },
   runTimeout(callback, delayTicks = 1) {
      return schedule(callback, delayTicks, false);
   },
   runInterval(callback, delayTicks = 1) {
      return schedule(callback, delayTicks, true);
   },
   clearRun(id) {
      timers.delete(id);
   },
   runJob(generator) {
      // Run the generator to completion at once; tests do not need the slicing.
      let steps = 0;
      let next = generator.next();
      while (!next.done && steps < 10000) {
         steps++;
         next = generator.next();
      }
      return steps;
   },
   beforeEvents: {
      startup: {
         subscribe(callback) {
            startupSubscribers.push(callback);
            return callback;
         },
      },
   },
   afterEvents: eventBus('systemAfter'),
};

function makeBlock(location, typeId = 'minecraft:stone') {
   return {
      location,
      typeId,
      dimension: makeDimension('overworld'),
      permutation: { type: { id: typeId } },
      isAir: typeId === 'minecraft:air',
      isLiquid: false,
      setPermutation(permutation) {
         this.permutation = permutation;
         this.typeId = permutation?.type?.id ?? this.typeId;
      },
      setType(typeId) {
         this.typeId = typeId;
      },
      getComponent() {
         return undefined;
      },
   };
}

const dimensionOverrides = new Map();
// One object per dimension name, like the real API: `commands` and `sounds`
// then keep what several calls recorded instead of resetting every time.
const dimensionCache = new Map();

// Override one dimension for a test, e.g. a fake with `fallBlocks` or a
// throwing `runCommand`. `undefined` or `null` removes the override.
export function setDimensionOverride(name, override) {
   if (!override) dimensionOverrides.delete(name);
   else dimensionOverrides.set(name, override);
}

export function makeDimension(name) {
   const override = dimensionOverrides.get(name) ?? {};
   return {
      id: name,
      commands: [],
      sounds: [],
      runCommand(command) {
         this.commands.push(command);
         return { successCount: 1, command };
      },
      spawnParticle() {},
      spawnEntity() {
         return undefined;
      },
      spawnItem() {
         return undefined;
      },
      fillBlocks(volume, permutation) {
         this.filled = this.filled ?? [];
         this.filled.push({ volume, permutation });
      },
      getTopmostBlock() {
         return { y: 64, typeId: 'minecraft:grass_block', isValid: true };
      },
      playSound(sound, location) {
         this.sounds.push({ sound, location });
      },
      getBlock(location) {
         return makeBlock(location);
      },
      getBlockFromRay() {
         return undefined;
      },
      getEntities() {
         return [];
      },
      getPlayers() {
         return [];
      },
      ...override,
   };
}

const scoreObjectives = new Map();
const displaySlots = new Map();
const dynamicProperties = new Map();
const worldPlayers = [];

class MockObjective {
   constructor(id, displayName) {
      this.id = id;
      this.displayName = displayName;
      this.scores = new Map();
   }
   setScore(participant, score) {
      this.scores.set(participant, score);
   }
   addScore(participant, score) {
      const next = (this.scores.get(participant) ?? 0) + score;
      this.scores.set(participant, next);
      return next;
   }
   getScore(participant) {
      return this.scores.get(participant);
   }
   removeParticipant(participant) {
      this.scores.delete(participant);
   }
   getParticipants() {
      return Array.from(this.scores.keys());
   }
   getScores() {
      return Array.from(this.scores.entries()).map(([participant, score]) => ({ participant, score }));
   }
}

export const scoreboard = {
   addObjective(id, displayName = id) {
      const objective = new MockObjective(id, displayName);
      scoreObjectives.set(id, objective);
      return objective;
   },
   getObjective(id) {
      return scoreObjectives.get(id);
   },
   getObjectives() {
      return Array.from(scoreObjectives.values());
   },
   removeObjective(id) {
      return scoreObjectives.delete(id);
   },
   setObjectiveAtDisplaySlot(slot, options) {
      const previous = displaySlots.get(slot);
      displaySlots.set(slot, options?.objective);
      return previous;
   },
   getObjectiveAtDisplaySlot(slot) {
      const objective = displaySlots.get(slot);
      return objective ? { objective } : undefined;
   },
   clearObjectiveAtDisplaySlot(slot) {
      return displaySlots.delete(slot);
   },
};

// Every `world.gameRules.<name>` must be a real GameRules property, so a typo
// (the old `locatorBar` for example) fails in a test instead of silently doing
// nothing in the game. The list comes from @minecraft/server
// 2.13.0-beta (38 properties) and matches test/apicheck.js.
const GAME_RULE_KEYS = new Set([
   'commandBlockOutput',
   'commandBlocksEnabled',
   'doDayLightCycle',
   'doEntityDrops',
   'doFireTick',
   'doImmediateRespawn',
   'doInsomnia',
   'doLimitedCrafting',
   'doMobLoot',
   'doMobSpawning',
   'doTileDrops',
   'doWeatherCycle',
   'drowningDamage',
   'fallDamage',
   'fireDamage',
   'freezeDamage',
   'functionCommandLimit',
   'keepInventory',
   'maxCommandChainLength',
   'mobGriefing',
   'naturalRegeneration',
   'playersSleepingPercentage',
   'playerWaypoints',
   'projectilesCanBreakBlocks',
   'pvp',
   'randomTickSpeed',
   'recipesUnlock',
   'respawnBlocksExplode',
   'sendCommandFeedback',
   'showBorderEffect',
   'showCoordinates',
   'showDaysPlayed',
   'showDeathMessages',
   'showRecipeMessages',
   'showTags',
   'spawnRadius',
   'tntExplodes',
   'tntExplosionDropDecay',
]);

// The values the mock starts with; reset() puts these back.
const gameRuleDefaults = Object.freeze({
   pvp: false,
   showCoordinates: false,
   sendCommandFeedback: true,
   playerWaypoints: 'everyone',
   doDayLightCycle: true,
});
const gameRuleValues = { ...gameRuleDefaults };

function assertGameRuleName(prop) {
   if (GAME_RULE_KEYS.has(prop)) return;
   throw new Error(
      'Unknown GameRules property "' +
         prop +
         '". GameRules has no such property: use dimension.runCommand("gamerule ...") for a rule without one.',
   );
}

// Reads and writes of an unknown rule throw, the way a typo should fail.
const gameRules = new Proxy(gameRuleValues, {
   get(target, prop) {
      if (typeof prop !== 'string' || prop in Object.prototype) return target[prop];
      assertGameRuleName(prop);
      return target[prop];
   },
   set(target, prop, value) {
      if (typeof prop === 'string') assertGameRuleName(prop);
      target[prop] = value;
      return true;
   },
});

export const world = {
   gameRules,
   scoreboard,
   afterEvents: eventBus('afterEvents'),
   beforeEvents: eventBus('beforeEvents'),
   sendMessage() {},
   getPlayers() {
      return worldPlayers.slice();
   },
   getAllPlayers() {
      // The real API keeps this as an alias of getPlayers().
      return worldPlayers.slice();
   },
   getDimension(id) {
      if (dimensionError) throw dimensionError;
      if (typeof id !== 'string' || id.length === 0) {
         throw new Error('Dimension id must be a string');
      }
      const known = { overworld: true, nether: true, the_end: true };
      if (!known[id]) throw new Error(`Dimension ${id} not found`);
      let dimension = dimensionCache.get(id);
      if (!dimension) {
         dimension = makeDimension(id);
         dimensionCache.set(id, dimension);
      }
      return dimension;
   },
   setDifficulty() {},
   getDynamicProperty(key) {
      return dynamicProperties.get(key);
   },
   setDynamicProperty(key, value) {
      if (value === undefined) dynamicProperties.delete(key);
      else dynamicProperties.set(key, value);
   },
   getEntity() {
      return undefined;
   },
   getTimeOfDay() {
      return 0;
   },
};

// Snapshot for __test.reset(): a test may replace these, so reset puts them back.
const defaultGameRules = gameRuleDefaults;
const originalGetDimension = world.getDimension;

export const GameMode = Object.freeze({
   Survival: 'survival',
   Adventure: 'adventure',
   Creative: 'creative',
   Spectator: 'spectator',
});

export const Difficulty = Object.freeze({
   Peaceful: 'peaceful',
   Easy: 'easy',
   Normal: 'normal',
   Hard: 'hard',
});

export const InputPermissionCategory = Object.freeze({
   Movement: 'movement',
   Camera: 'camera',
});

export const CommandPermissionLevel = Object.freeze({
   Any: 0,
   GameDirectives: 1,
   Admin: 2,
   Host: 3,
   Owner: 4,
});

export const CustomCommandStatus = Object.freeze({
   Success: 0,
   Failure: 1,
});

export const DisplaySlotId = Object.freeze({
   BelowName: 'belowName',
   Sidebar: 'sidebar',
   List: 'list',
});

export const ObjectiveSortOrder = Object.freeze({
   Ascending: 0,
   Descending: 1,
});

export const EntityDamageCause = Object.freeze({
   entityAttack: 'entityAttack',
   projectile: 'projectile',
   fall: 'fall',
   lava: 'lava',
   fire: 'fire',
   fireTick: 'fireTick',
   drowning: 'drowning',
   void: 'void',
   explosion: 'explosion',
   magic: 'magic',
   selfDestruct: 'selfDestruct',
});

export const EquipmentSlot = Object.freeze({
   Mainhand: 'Mainhand',
   Offhand: 'Offhand',
   Head: 'Head',
   Chest: 'Chest',
   Legs: 'Legs',
   Feet: 'Feet',
});

export const ItemComponentTypes = Object.freeze({
   Enchantable: 'minecraft:enchantable',
   Durability: 'minecraft:durability',
});

// Constructible like the real class: `new EnchantmentType('minecraft:efficiency')`.
export class EnchantmentType {
   constructor(id) {
      this.id = id;
   }
}

export const PlayerWaypointsMode = Object.freeze({
   Off: 'off',
   Everyone: 'everyone',
});

export const BlockPermutation = {
   resolve(id) {
      return Object.freeze({ type: { id } });
   },
};

export const BlockVolume = class BlockVolume {
   constructor(from, to) {
      this.from = from;
      this.to = to;
   }
};

export const MolangVariableMap = class MolangVariableMap {
   setColorRGBA() {}
   setFloat() {}
   setVector3() {}
};

export const ItemStack = class ItemStack {
   constructor(typeId, amount = 1) {
      this.typeId = typeId;
      this.amount = amount;
      this.lore = [];
   }
   getComponent() {
      return undefined;
   }
   clone() {
      const copy = new ItemStack(this.typeId, this.amount);
      copy.lore = this.lore.slice();
      copy.components = this.components;
      return copy;
   }
   getLore() {
      return this.lore.slice();
   }
   setLore(lines) {
      this.lore = Array.from(lines ?? []);
      return this;
   }
};

// Test-only controls. Import this object from './mock/minecraft-server.js'
// (same module instance the scripts get).
export const __test = {
   advanceTicks(count = 1) {
      for (let i = 0; i < count; i++) {
         currentTick++;
         runDueTimers();
      }
   },
   get pendingTimers() {
      return timers.size;
   },
   listeners(kind, name) {
      return eventSignals[kind]?.get(name)?.handlers.length ?? 0;
   },
   emit(kind, name, payload) {
      const signal = eventSignals[kind]?.get(name);
      if (!signal) return 0;
      const handlers = signal.handlers.slice();
      for (let i = 0; i < handlers.length; i++) handlers[i](payload);
      return handlers.length;
   },
   emitWorld(name, payload) {
      return this.emit('afterEvents', name, payload) + this.emit('beforeEvents', name, payload);
   },
   reset() {
      timers.clear();
      startupSubscribers.length = 0;
      currentTick = 0;
      nextTimerId = 1;
      dimensionError = null;
      dimensionCache.clear();
      dimensionOverrides.clear();
      world.getDimension = originalGetDimension;
      Object.assign(gameRuleValues, defaultGameRules);
      for (const key of GAME_RULE_KEYS) {
         if (!(key in defaultGameRules)) delete gameRuleValues[key];
      }
      for (const kind of Object.keys(eventSignals)) eventSignals[kind].clear();
      scoreObjectives.clear();
      displaySlots.clear();
      dynamicProperties.clear();
      worldPlayers.length = 0;
   },
   dynamicProperties,
   worldPlayers,
   failDimensionLookup(error = new Error('Dimension lookup failed')) {
      dimensionError = error;
   },
   emitStartup(init) {
      for (let i = 0; i < startupSubscribers.length; i++) startupSubscribers[i](init);
   },
};
