// Shared helpers for unit tests.

import { __test } from './mock/minecraft-server.js';

const CONSOLE_METHODS = ['log', 'info', 'error', 'warn', 'trace', 'table', 'group', 'groupEnd', 'count'];

// Replace the console methods for one test and collect the messages.
// Register with `t.after` so the real console comes back even on failure.
export function captureConsole(t) {
   const original = {};
   const logs = [];
   const errors = [];
   const warns = [];
   const others = [];

   for (const name of CONSOLE_METHODS) {
      original[name] = console[name];
      console[name] = (...args) => {
         const text = args.map(String).join(' ');
         if (name === 'error') errors.push(text);
         else if (name === 'warn') warns.push(text);
         else if (name === 'log' || name === 'info') logs.push(text);
         else others.push(name + ': ' + text);
      };
   }

   t.after(() => {
      for (const name of CONSOLE_METHODS) console[name] = original[name];
   });

   return {
      logs,
      errors,
      warns,
      others,
      all: () => [].concat(logs, errors, warns, others),
   };
}

// Drop the console output of one test and keep nothing, for modules that log on
// every call and whose text the test does not check.
export function silenceConsole(t) {
   const original = {};
   for (const name of CONSOLE_METHODS) {
      original[name] = console[name];
      console[name] = () => {};
   }
   t.after(() => {
      for (const name of CONSOLE_METHODS) console[name] = original[name];
   });
}

// Wait one microtask turn so promise rejections reach their handlers.
export function flushMicrotasks() {
   return new Promise((resolve) => setTimeout(resolve, 0));
}

// A new id for each player made without one, so two players in a test never
// share a cache key by accident (`player-1`, `player-2`, ...).
let playerIdCounter = 0;

// Minimal player stand-in. Defaults cover the members the addon calls on
// every player; `overrides` can replace any of them.
export function makePlayer(overrides = {}) {
   return {
      id: overrides.id ?? 'player-' + ++playerIdCounter,
      name: overrides.name ?? 'Steve',
      typeId: overrides.typeId ?? 'minecraft:player',
      isValid: overrides.isValid ?? true,
      dimension: overrides.dimension ?? { id: 'overworld' },
      location: overrides.location ?? { x: 0, y: 64, z: 0 },
      hasTag: () => false,
      addTag: () => true,
      removeTag: () => true,
      getDynamicProperty: () => undefined,
      setDynamicProperty: () => {},
      getComponent: () => undefined,
      teleport: () => {},
      getGameMode: () => 'survival',
      setGameMode: () => {},
      playSound: () => {},
      onScreenDisplay: { setActionBar: () => {}, setTitle: () => {}, setSubtitle: () => {} },
      sendMessage: () => {},
      selectedSlotIndex: 0,
      inputPermissions: { setPermissionCategory: () => {} },
      getRotation: () => ({ x: 0, y: 0 }),
      getViewDirection: () => ({ x: 0, y: 0, z: 1 }),
      addExperience: () => {},
      addLevels: () => {},
      applyDamage: () => true,
      applyKnockback: () => {},
      addEffect: () => {},
      removeEffect: () => {},
      ...overrides,
   };
}

const SCRIPTS_ROOT = new URL('../../behavior_packs/uhcrun-b/scripts/', import.meta.url);

function addonModule(relPath) {
   return import(new URL(relPath, SCRIPTS_ROOT).href);
}

/**
 * Clear the mock and the addon state that outlives one event: queued messages
 * and effects, the cache maps, revive state and the border context. Call it at
 * the start of a test, or in `t.after`, so the next test in the same file cannot
 * pass on what this one left behind.
 *
 * It does not remove CacheRegistry entries (the registry has no clear-all) and
 * it does not reset the offline stats: `playerStats` and `teamStats` hold data
 * that the addon reads back from dynamic properties.
 * @returns {Promise<void>}
 */
export async function resetAddonState() {
   __test.reset();

   const [messages, effects, cache, stateCache, team, revive, border] = await Promise.all([
      addonModule('shared/MessageBatcher.js'),
      addonModule('shared/AddEffectBatcher.js'),
      addonModule('features/cache/CacheManager.js'),
      addonModule('features/cache/State_Cache.js'),
      addonModule('features/team/State_Team.js'),
      addonModule('features/revive/State_Revive.js'),
      addonModule('features/border/BorderState.js'),
   ]);

   messages.clearQueues();
   effects.clearQueues();

   stateCache.playerTeamCache.clear();
   team.clearPlayerStats();
   team.clearDeathLocations();
   revive.clearAllReviveRuntime();
   // The world has no players now, so this empties the player caches.
   cache.clearRuntimeCaches();

   const fresh = border.GameContext();
   fresh.objective = null;
   fresh.checkInterval = null;
   fresh.countdownIntervalId = null;
   Object.assign(border.ctx, fresh);
}
