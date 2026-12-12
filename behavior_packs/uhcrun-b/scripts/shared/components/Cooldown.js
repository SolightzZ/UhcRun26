import { system } from '@minecraft/server';

// Per-key cooldown. One owner for the "last used tick" pattern that used to be
// copied into every plugin (knockback, axe, tnt, enchant).
//
//   store: any Map-like object, so an LRUMap registered in CacheRegistry keeps
//   its max size and TTL cleanup.
//
//   ready() returns true and records the tick when the key may act again.
export class Cooldown {
   constructor(windowTicks, store = new Map()) {
      this.window = Math.max(0, windowTicks | 0);
      this.store = store;
   }

   ready(key, now = system.currentTick) {
      if (key === undefined || key === null) return false;
      const last = this.store.get(key);
      if (last !== undefined && now - last < this.window) return false;
      this.store.set(key, now);
      return true;
   }

   // Record the tick without asking if the key may act. Use this when the
   // cooldown starts after the work is done (for example after a revive).
   start(key, now = system.currentTick) {
      if (key === undefined || key === null) return;
      this.store.set(key, now);
   }

   remaining(key, now = system.currentTick) {
      const last = this.store.get(key);
      if (last === undefined) return 0;
      const left = this.window - (now - last);
      return left > 0 ? left : 0;
   }

   clear(key) {
      this.store.delete(key);
   }
}
