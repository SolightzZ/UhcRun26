# DESIGN.md — UHCRun scripts

Software design of `behavior_packs/uhcrun-b/scripts/`.
`ARCHITECTURE.md` shows the map (files, layers, events). This file shows the
design: which patterns the code uses, who owns each piece of state, how the
main algorithms work, and which constraints shaped them.

Read this before you change a shared module or a hot path.

---

## 1. Design goals

The code is shaped by five forces, in this order:

1. **The watchdog.** BDS kills a script that blocks the tick. No loop may run
   over many players or blocks in one tick without a budget.
2. **Restart survival.** A match must survive a server restart. Important data
   goes to Dynamic Properties.
3. **Tiny memory budget.** 54 players × many caches × a long match. Every cache
   is bounded and every player entry has an owner that deletes it.
4. **No build step.** Plain ES modules, singleton objects, no framework, no
   decorators, no build. A change is a file edit plus a server restart.
5. **One failure must not stop the match.** Every entry point catches its own
   errors and logs them with a tag.

These goals explain almost every pattern below.

---

## 2. Pattern catalog

| Pattern | Where | Why |
|---|---|---|
| Composition root | `main.js` | one place that knows all modules; import order is explicit |
| Event adapter + fan-out | `events/*` + `runEventHandlers` | one subscription per event; handlers stay isolated |
| Singleton module object | `export default new X()` in features, plugins, shared | no injection container; a stable single instance per script load |
| MVC per plugin | `plugin/*/Model.js`, `Service.js`, `Controller.js` | separates data, side effect and event glue; one rule = one folder |
| Registry | `shared/CacheRegistry.js`, `shared/MenuRouter.js`, `CommandMap` | add a cache, menu or command without editing the caller |
| Producer/consumer queue | `shared/MessageBatcher.js`, `AddEffectBatcher.js` | decouples game code from engine calls; one flush per tick |
| Bounded queue | `shared/OpQueue.js`, axe job queue | caps memory and keeps `shift` O(1) |
| LRU + TTL map | `shared/LRUMap.js` | bounds player state; stale entries expire |
| Cooldown guard | `shared/components/Cooldown.js` | one decision point for "too soon?" |
| Object pool | `Util.createLoc/freeLoc` | avoids garbage in per-tick loops |
| Dirty flag + render cache | border, leaderboard, team nametags | skip work when nothing changed |
| Generator job | `plugin/axe/Service.js`, border fill tasks | pause and resume work across ticks |
| Swap-remove | cache arrays, `OpQueue.removeAt` | O(1) delete when order does not matter |
| Fixed-point ring buffer | `plugin/anticheat-cps` | CPS window in a `Uint8Array`, no per-hit allocation |
| Mutex | `commands/lifecycle.js` | match commands cannot overlap |
| Lazy init + cache | `Util.getOverworld`, axe `getAir`, shrink config lookup | avoid repeated native calls |

---

## 3. Module contracts

Each layer has a small contract. Keep to it and modules stay independent.

### `events/*`

```js
world.afterEvents.someEvent.subscribe((event) => runEventHandlers(handlers, event));
```

- The file owns the subscription and nothing else.
- A handler is a plain function `(event) => void`. It may be async, but the
  caller does not await it.
- A handler must not throw by design. `runEventHandlers` catches, but a caught
  error means lost work.

### `features/*`

- Default export is a singleton object with methods, or named functions.
- Public methods never throw for expected game states. They return early.
- A feature may read other features. It must not import `ui/`.
- Long work calls `batchPlayers` or a job queue. It does not loop players in
  one tick.

### `plugin/*`

- `Model.js`: frozen config, per-player caches, no world writes. It may read a
  cache from `features/` (auto-smelt reads the alive player count).
- `Service.js`: all effects. It may call `shared/`. It does not subscribe.
- `Controller.js`: event methods plus cache cleanup on leave. It does not hold
  config.
- State lives only in the Model, so a test can reset one object.

### `shared/*`

- Bottom layer: no imports from `features/`, `plugin/`, `ui/` or `commands/`.
- No timers of its own except the batchers, which use `system.run` once per
  scheduled flush.
- Error helpers are re-exported from `Util.js` for compatibility.

### `ui/*`

- Each module calls `setNav(name, fn)` at load and exports the open function.
- Form code receives a `Player` and optional args. It never loops all players.
- Navigation uses `go(player, name)`. Do not import another UI module to open it.

### `commands/*`

- A handler is `(source) => void`, runs inside `system.run`, and does not throw.
- Lifecycle commands call `beginLifecycle(name)` first and `endLifecycle(name)`
  in a `finally`.
- The `CommandMap` entry is the only registration point.

---

## 4. State ownership

One owner writes each piece of state. Everyone else reads or calls the owner.
This rule prevents the "two modules disagree" bugs that a shared Map causes.

| State | Owner (writer) | Readers | Lifetime |
|---|---|---|---|
| `allPlayersCache`, `uhcPlayersCache` | `features/cache/CacheManager.js` | many | rebuilt from `world.getPlayers()` |
| `playerCache`, `playerTeamCache`, `inventoryCache` | `CacheManager` | many | deleted on leave |
| `uhcPlayerIds` | `CacheManager`, `TeamActions` | border, match, plugins | deleted on death/leave/end |
| `teamPlayerIndex` | `State_Team` via `TeamActions` | team, match | rebuilt on refresh |
| `playerStats`, `teamStats` | `State_Team` via `StatsManager` / `TeamActions` | leaderboard, rank | match lifetime, saved to DP |
| `deathLocation` | `State_Team` via `DeathManager` | revive | deleted after revive/reset |
| `ctx` (border) | `features/border/BorderState.js` | border modules | match lifetime |
| `renderCache` | border, leaderboard | render paths | invalidated by dirty flags |
| plugin player caches | each `plugin/*/Model.js` | its Service | deleted on leave |
| `isGameRunning` and scoreboard objects | `features/match/State_Game.js` | match, team, cache | match lifetime |
| menu handlers | `MenuRouter` | commands, features | script lifetime |

Three rules follow from this table:

1. Player-keyed caches use `player.id` (string). A player object does not
   survive across events.
2. On leave, `purgePlayerCacheOnLeave(id)` deletes the player from every
   registered cache (`cacheRegistry.purgePlayer`). A plugin that adds a cache
   must register it or clean it in its Controller.
3. `playerStats` is never deleted on leave. It is the in-memory source of truth
   for the next save, so a mid-match disconnect keeps kills and deaths.

---

## 5. Data model

### Dynamic Properties (persistent)

| Key | Scope | Shape |
|---|---|---|
| `uhcrun:team` | player | team id string, for example `team3` |
| `uhc_playerStats` | world | JSON `{ v, players }`; `players` maps player id → `{ name, teamId, kills, deaths }` |
| `uhc_teamStats` | world | JSON flat map: team id → `{ kills, deaths }` (9 fixed teams) |
| `uhc_ranks` | world | JSON map of rank points |

Writes are guarded:

```js
if (fitsUtf8ByteLimit(json, DP_SIZE_LIMIT)) property = json;
```

`fitsUtf8ByteLimit` first checks `str.length * 3 <= limit`, a safe upper bound.
Only a payload near the limit pays for the exact `utf8ByteLength` scan. There is
no `TextEncoder` in the Bedrock runtime, so the byte count is hand-written.

Saves are debounced: `scheduleSaveStats()` sets a dirty flag and a task, so a
burst of kills produces one DP write, not one write per kill. The outer object
carries a schema version `v`, so the player map can change shape in a later
release. If a save is too large, `StatsManager` prunes offline entries that hold
no stats and tries once more. `serializeStatsPayload()` is the single shape
source, so `addon:db` memory bytes match written bytes.

### Scoreboard

`uhcBoard` shows the leaderboard. Separate objectives hold kills, deaths and
team kills. `ScoreboardManager` is the only module that creates or removes
objectives and participants. Team names include the colour code.

### In-memory only

Border context, hit registry, kill streaks, multi-kill counters, revive
sessions, render caches, and plugin caches. Losing these on restart is
acceptable; the match resets.

---

## 6. Key algorithms

### 6.1 Message batching and tick budget

Problem: 54 players × several messages per kill can exceed the tick budget.

Design:

- Game code calls an `enqueue*` function. It never calls `sendMessage` in a loop.
- Four independent queues: world messages, per-player operations (message,
  title, sound), action bars, dimension sounds.
- One `system.run` flush is scheduled per queue and coalesced while pending.
- The per-player flush stops at either `MAX_PLAYER_OPS = 16` operations or
  `TICK_TARGET_BUDGET = 432` player calls (8 ops × 54 players, the old worst
  case). Small ops drain fast; a full-server broadcast costs the same as before.
- Duplicate ops in the same flush window are dropped by a key that includes the
  recipient signature, so the same text to two different teams is not lost.
- The dedupe set is cleared only when the queue is empty. An op still waiting
  for the next tick must keep blocking its duplicate.

Trade-off: a message can arrive up to a few ticks late. This is invisible to
players and protects the watchdog.

### 6.2 Tree felling job (`plugin/axe`)

Problem: a jungle tree is up to 67 leaves and 16 logs. Breaking it in one event
blocks the tick.

Design:

- The event only enqueues a job. It checks a per-player cooldown, a per-player
  job cap (3), a global queue cap (50), and a global active cap (4).
- Each job is a generator run with `system.runJob`, so the engine slices it.
- The generator yields after 6 log breaks, 18 leaf breaks, or every 50 leaf
  scans. Work is resumable and cancellable: every loop checks `player.isValid`.
- Job selection is fair: it prefers a job from a different player than the last
  scheduled one, so one player cannot starve others.
- The leaf scan is a bounded BFS with a visited set of hashed coordinates. The
  block cap (400) and radius (3) bound the scan on big builds.
- Item drops are batched into one stack per 8 logs, not one item entity per
  block.
- Tool wear is applied once per tree, by number of logs, through
  `wearHeldItem()`.

Trade-off: a tree can take a few ticks to fall. The result looks natural.

### 6.3 Border shrink (`features/border`)

- Checkpoints define the radius path. For the current radius, a cached lookup
  (`SHRINK_CONFIG`) returns shrink duration and rest time. The lookup caches
  only the last target radius, so the per-tick path is one comparison.
- `ctx` holds all border state in one object. `resetContext` copies a fresh
  object's keys into the same reference, so modules that captured `ctx` stay
  valid.
- Geometry is computed once per change (`borderManagerSyncGeometry`), not per
  tick.
- Particles use a fixed window and a per-tick spawn cap. The renderer skips work
  when the radius and player count did not change.
- The guard path (`BorderGuard`) runs in `before` events, where cancellation is
  allowed. It cancels placement inside the lock radius and interaction outside
  the border.

### 6.4 Block filler

Problem: clearing the area outside the final border is millions of block edits.

Design:

- Work is expressed as tasks with a known block count, not as nested loops.
- A fill queue processes a fixed budget per tick, plus a retry queue for chunks
  that are not loaded yet. Unloaded chunks are retried, not dropped.
- Layered pattern tasks are tracked per player, with cleanup of dead tasks.
- One `mainTick` drives everything. On any error it calls `fillReset()` so the
  system never stays half-broken.
- The end sequence waits for pending fill work before the next stage
  (`shouldAdvanceEndSequence`). Stages are data (`END_SEQUENCE_STATE`), so the
  order is readable.
- Chunk cache is reset each tick, because chunk state changes.

### 6.5 CPS anticheat

- Each player has a `Uint8Array` ring buffer of 24 hit timestamps, stored as
  low 8 bits of the tick, rebuilt against a tick base.
- No object allocation per hit. A count scans backwards and stops at the first
  hit outside the window.
- Warning at 18 CPS, kick at 24. A warning repeats at most once per 20 ticks,
  then the buffer is cleared. Actions are deferred with `system.run`, because the
  event runs in a read-only phase.
- State is an `LRUMap(80, 200)` with a custom cleanup that checks the newest and
  the oldest buffer entry.

### 6.6 Cache lifecycle

```
playerSpawn ──▶ record name/id, add to caches, team index
playerLeave ──▶ purgePlayerCacheOnLeave(id)
                  ├─ remove from arrays (swap-remove)
                  ├─ delete player keys from maps
                  ├─ delete death location, hit records
                  ├─ cacheRegistry.purgePlayer(id)
                  └─ keep playerStats for the next save
every 100t  ──▶ cacheRegistry.cleanupAll(tick)   // TTL caches
             └─ purgeOrphanInventoryCache()      // container without player
```

A cache is "registered" when it has `cleanup(tick)`. It is "player-purgeable"
when it also has `delete(id)`. `CacheRegistry` only calls methods that exist, so
a simple Map can be registered for cleanup only.

---

## 7. Error design

Error policy has three levels:

| Level | Tool | Use |
|---|---|---|
| Boundary | `runEventHandlers`, `safeTask`, `handleAsync` | engine callbacks; never let an error reach the engine |
| Expected failure | early return, `logWarn` | invalid player, missing block, wrong game state |
| Impossible state | `assert` + `UhcError(code)` | a broken invariant; the boundary catches it and logs the code |

Rules:

- Every deferred callback (`system.run`, `runInterval`, `runTimeout`, form
  `.then`) is wrapped with `safeTask(tag, fn)`.
- Native calls that can throw (`getDimension`, `teleport`, `runCommand`,
  `getBlock`) sit in `try/catch` with a tag.
- Logs use a short tag (`Axe`, `Border`, `Command`). The tag is the search key
  in `log.log`.
- A caught error must not be silent. Log it or return an explicit fallback.
- Never swallow an error that means lost match progress. Let it reach the
  boundary, or rethrow with `propagate`.

---

## 8. Design constraints from the engine

| Constraint | Design response |
|---|---|
| No `TextEncoder` | hand-written `utf8ByteLength` |
| DP value limit ~900 KB | size guard before write, split by key (stats/team/rank) |
| Watchdog kills slow scripts | tick budgets, jobs, batching, caps |
| Read-only event phase | `system.run` for world writes; cancel only in `before` events |
| Entity objects expire | cache by `player.id`, re-check `isValid` before use |
| ES module cache in BDS memory | restart after a change; no hot reload assumption |
| No build step | plain JS, no TypeScript syntax, no bundler |
| Cross-dimension teleport with passengers throws | release passengers first (see `AGENTS.md`) |

---

## 9. Test design

`node test/unit.js` runs every `test/unit/*.test.js` in Node with a mock of
`@minecraft/server`. Design consequences:

- Modules import the engine only through `@minecraft/server`, and the loader
  maps it to `test/unit/mock/`. No module reads `require` or globals.
- Singletons keep state between tests, so tests call `resetAddonState()` and
  `clearQueues()` helpers.
- Player factories (`makePlayer`) build valid mock players with ids, tags and
  inventory, so cache and team logic runs without the game.
- Timing guards exist as regression tests, not as real MSPT measurement:
  `mainload` (cold load under 1200 ms) and `player54` (54-player tick under
  100 ms).
- Wiring tests replace features with spies through `event-stubs.js` and check
  that each `events/*` file passes the event to the right feature.

Add a test when you change an algorithm with a numeric limit (budget, cap,
window). A change to a limit alone is not covered by a type check.

---

## 10. Extension checklists (design view)

**New cache**

1. Create it in the owning feature's `State_*.js` or a plugin Model.
2. Give it `cleanup(tick)` if it has TTL, and `delete(id)` if it is per player.
3. Register it in `events/system-runInterval.js` with `cacheRegistry.register`.
4. Delete entries in the matching leave path.

**New hot-path work**

1. Decide the budget: operations per tick or player calls per tick.
2. If it is over many players, use `batchPlayers`.
3. If it is over many blocks, use a generator with `system.runJob`, like axe.
4. If it is over many players with the same output, use a batcher.

**New persistent data**

1. Pick the DP key. Add a new key if the payload is large.
2. Serialize to JSON, guard with `fitsUtf8ByteLimit`.
3. Debounce the save with the dirty flag pattern in `StatsManager`.
4. Add the key to `AGENTS.md` and `ARCHITECTURE.md` data sections.

**New form flow**

1. Register with `setNav` and import in `main.js`.
2. Pass data as arguments, not through module state.
3. Wrap the `show()` result in `safeTask`.

---

## 11. Known trade-offs

| Choice | Cost | Benefit |
|---|---|---|
| Global singletons | harder to isolate in tests; `resetAddonState` needed | simple, no DI, stable identity |
| In-memory caches | must be purged by hand; restart loses runtime data | fast reads in hot paths |
| Message batching | messages can be a few ticks late | watchdog safety under 54 players |
| Generator jobs | more complex control flow | resumable, fair, cancellable work |
| Poll interval (100/200t) | cleanup is not immediate | one timer instead of many |
| JSON in Dynamic Properties | whole-map rewrite per save | one key, simple format, easy to inspect |
| Swap-remove arrays | order is not preserved | O(1) removal |
| Duplicate UI code between admin and player menus | some repeated form code | each flow stays readable and independent |

These are deliberate. Do not "fix" one without measuring the effect on the
watchdog and on memory.
