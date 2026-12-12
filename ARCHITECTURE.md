# ARCHITECTURE.md — UHCRun scripts

Software architecture of `behavior_packs/uhcrun-b/scripts/`.
This file describes the code that exists today. `AGENTS.md` is the rule book;
this file is the map. `DESIGN.md` explains the design choices and algorithms.

Numbers from `node test/structure.js`: **130 `.js` files**, **35 folders**,
**11,858 lines**, **389 KB**. Import graph from `node test/flowchart.js`:
**572 edges**, no duplicate edges, no broken relative import.

---

## 1. What the addon does

UHCRun is a UHC (Ultra Hardcore) battle-royale mini game for Minecraft Bedrock.
The scripts own the whole match:

- team assignment (9 teams, maximum 54 players)
- match lifecycle: setup, start, end, reset
- shrinking world border with block filler and particles
- kill, death, revive, rank, stats and leaderboard
- a set of small gameplay plugins (auto smelt, tree felling, knockback, and more)
- in-game forms (menus) and 10 custom commands

There is no build step. BDS loads `main.js` directly.

---

## 2. Directory layout

```
scripts/
├── main.js                     entry: side-effect imports only (20 events + 7 ui)
├── AGENTS.md                   pointer to the repo root AGENTS.md
├── constants/                  frozen config data
│   ├── game.js                 CONFIG, TEAMS, SPAWN_CONFIG, TICKING_AREAS, messages
│   └── leaderboard.js
├── events/                     one file = one Bedrock event, fan-out here
├── features/                   game domain logic (11 areas)
├── plugin/                     small gameplay rules in MVC form (12 plugins)
├── commands/                   custom command handlers + lifecycle mutex
├── shared/                     infrastructure used by every layer
│   └── components/             Cooldown, SoundCycle, HeldItem
└── ui/                         forms; register themselves with MenuRouter
```

Folder sizes (approximate share of the 130 files):

| Folder | Files | Role |
|---|---|---|
| `features/` | 42 | domain logic |
| `plugin/` | 35 | MVC gameplay rules |
| `ui/` | 8 | forms |
| `events/` | 20 | event adapters |
| `shared/` | 14 | infrastructure |
| `commands/` | 8 | commands |
| `constants/` | 2 | data |
| root | 1 `.js` + 1 `.md` | entry + doc pointer |

Biggest files: `features/match/MatchManager.js` (604 lines),
`features/team/TeamActions.js` (371), `features/rank/RankData.js` (368),
`plugin/axe/Service.js` (359), `features/match/MatchTeleport.js` (351).

---

## 3. Layers and dependency rules

```
                 ┌──────────────┐
   Bedrock  ───▶ │   events/    │  one subscription per file
                 └──────┬───────┘
                        │ runEventHandlers(handlers, event)
          ┌─────────────┼──────────────┬──────────────┐
          ▼             ▼              ▼              ▼
    ┌──────────┐  ┌──────────┐   ┌──────────┐   ┌──────────┐
    │features/ │  │ plugin/  │   │commands/ │   │  shared/ │
    └────┬─────┘  └────┬─────┘   └────┬─────┘   └────┬─────┘
         │             │              │              │
         └─────────────┴──────────────┴──────────────┘
                        │ go(player, name) only
                        ▼
                    ┌────────┐
                    │  ui/   │  registers with shared/MenuRouter.js
                    └────────┘
```

Rules:

1. `events/` may import `features/`, `plugin/`, `ui/` (for command entry) and `shared/`.
2. `features/` and `plugin/` must **not** import `ui/`. They open a menu with
   `go(player, 'name')` from `shared/MenuRouter.js`.
3. `ui/` may import `features/` read APIs (for example team or rank data) and `shared/`.
4. `shared/` imports nothing from the other layers. It is the bottom layer.
5. `constants/` holds data only. It imports nothing.
6. `plugin/*` follows MVC:
   `Controller.js` takes the event → `Model.js` holds config, caches and state →
   `Service.js` does the side effect. An event calls the Controller, never the Service.
7. `main.js` is the only composition root. A new event or UI module is dead code
   until it is imported there.

---

## 4. Boot order

`main.js` imports, in order:

1. `events/system-runInterval.js` — registers TTL caches and the 100/200 tick tasks.
2. `events/system-startup.js` — subscribes to `system.beforeEvents.startup`
   (custom commands) and queues three `system.run` tasks: leaderboard render,
   team startup, stats startup.
3. The other 18 `events/world-*.js` files — each subscribes to one event.
4. Seven `ui/*` files — each calls `setNav(name, fn)` at load time.

Consequence: if a UI file is not imported in `main.js`, its menu name is unknown
and `go()` logs `Menu "x" not registered`.

---

## 5. Event layer

Every `events/world-*.js` has the same shape:

```js
const afterEvents = [handlerA, handlerB];
world.afterEvents.someEvent.subscribe((event) => runEventHandlers(afterEvents, event));
```

`runEventHandlers()` (in `shared/Util.js`) calls each handler in a `try/catch`
and also catches async rejections. One broken handler cannot stop the others.

| Event file | Bedrock event | Handlers |
|---|---|---|
| `system-startup.js` | `system.beforeEvents.startup` | `HandlerCustomCommands`; then leaderboard, team, stats init |
| `system-runInterval.js` | intervals | `handlerHit` / 200t; cache cleanup + orphan inventory purge / 100t |
| `world-entityDie.js` | `entityDie` | `HandlerOnDeath` (team) |
| `world-entityHitEntity.js` | `entityHitEntity` | `anticheat-cps` |
| `world-entityHurt.js` | `entityHurt` | `HandlerOnHurt` (death), `knockback` |
| `world-entityItemPickup.js` | `entityItemPickup` | `item-pickup` |
| `world-entitySpawn.js` | `entitySpawn` | `block-interact-guard` |
| `world-itemCompleteUse.js` | `itemCompleteUse` | `item-consume-effects` |
| `world-itemUse.js` | `itemUse` | `HandlerRevive` (team) |
| `world-playerBreakBlock.js` | `beforeEvents.playerBreakBlock` | `BorderManager.handlePlayerBreakBlock` |
| `world-playerBreakBlockAfter.js` | `playerBreakBlock` | `auto-smelt`, `axe` |
| `world-playerHotbarSelectedSlotChange.js` | `playerHotbarSelectedSlotChange` | `enchant` |
| `world-playerInteractWithBlock.js` | `beforeEvents.playerInteractWithBlock` | border guard, `block-interact-guard` |
| `world-playerInteractWithEntity.js` | `beforeEvents.playerInteractWithEntity` | border guard, `HandlerCancelNPC` |
| `world-playerLeave.js` | `playerLeave` | `MatchManager`, `HandlerOnLeave`, cps, auto-smelt, axe, enchant, knockback, tnt |
| `world-playerPlaceBlock.js` | `beforeEvents.playerPlaceBlock` | border guard |
| `world-playerPlaceBlockAfter.js` | `playerPlaceBlock` | `tnt-instant` |
| `world-playerSpawn.js` | `playerSpawn` | stats name/id, `HandlerOnSpawn`, cps, `MatchManager`, leaderboard refresh |
| `world-pressurePlatePush.js` | `pressurePlatePush` | `plate-knockback` |
| `world-projectileHitEntity.js` | `projectileHitEntity` | `fishing-hod`, `projectile-hit-sounds` |

The `before*` handlers can change the game state before it happens (cancel
interaction, block placement). The `after*` handlers only react.

---

## 6. Features

| Area | Files | Responsibility |
|---|---|---|
| `match/` | `MatchManager`, `MatchTeleport`, `MatchVictory`, `State_Game` | match lifecycle: start, game loop, victory countdown, end, reset, spread players |
| `team/` | `TeamManager`, `TeamActions`, `TeleportManager`, `State_Team` | team membership, nametags, indexes, player setup/teardown, team teleport |
| `border/` | `BorderManager`, `BorderGuard`, `BorderShrink`, `BorderParticle`, `BorderScoreboard`, `BorderState`, `BorderWarningDamage` | shrinking border, damage outside, block placement lock, particles, HUD |
| `block-filler/` | `BlockFiller`, `BlockFillerFillQueue`, `BlockFillerPatternEnqueue`, `BlockFillerTaskBuilder`, `BlockFillerEndSequence`, `BlockFillerConstants`, `BlockFillerUtil` | fills the area outside the final border, with a job queue across ticks |
| `cache/` | `CacheManager`, `State_Cache`, `ItemVacuum` | runtime player caches, cache refresh, orphan purge, item vacuum |
| `death/` | `DeathManager`, `DeathUI` | death handling, death locations, spectator flow |
| `kill/` | `HitTracker`, `KillAnnouncer` | recent hit tracking, kill streaks, multi-kill messages |
| `leaderboard/` | `LeaderboardManager`, `LeaderboardData`, `LeaderboardFormat` | scoreboard/NPC leaderboard and its render cache |
| `rank/` | `RankData`, `RankTiers` | rank points and tiers, stored in a dynamic property |
| `revive/` | `ReviveManager`, `ReviveSession`, `ReviveCooldown`, `ReviveUtil`, `State_Revive` | revive channel, head item, cooldown, session state |
| `stats/` | `StatsManager`, `ScoreboardManager`, `DbGauge` | kills/deaths, scoreboard IDs, DP size gauge |

`features/*/State_*.js` files hold module-level mutable state. They export plain
getters/setters and shared caches. They import no game events.

### `MatchManager` shape

`MatchManager` is a singleton class (`export default new MatchManager()`).
Its methods group into four flows:

- **start**: `startGameUhc` → `setupPlayers` → `playerSetupHandleGameStart`,
  `playerSetupGiveItems`, `playerSetupReleasePlayers`, `playerSetupUnlockMovement`,
  `playerSetupDisplayGameStart` → `gameLoopRun`, `gameLoopWorld`,
  `gameLoopPlayersTick`, `gameLoopHandleWorldStart`
- **victory**: `handleVictoryOutcome` → `triggerVictoryWin` / `triggerVictoryDraw`
  → `startEndCountdown`
- **end**: `endGameUhc` → `cleanupGameState` → `resetPlayerStates`,
  `restoreWorldSettings`
- **reset**: `resetGameUhc` → `cleanupResetState` → `resetAllPlayers`,
  `restoreWorldDefaults`

The game loop reads and writes `State_Game.js` (`isGameRunning`, countdown flag,
stats-dirty flag, scoreboard objects).

---

## 7. Plugins (MVC)

Each plugin is a self-contained gameplay rule. `Model` is a singleton with frozen
config and per-player caches (`LRUMap` with a `cleanup(tick)` method).
`Controller` receives the event and removes player state on leave.
`Service` performs the world change.

| Plugin | Trigger | Behavior |
|---|---|---|
| `anticheat-cps` | `entityHitEntity`, `playerSpawn` | 18 CPS limit, 24 hard limit in a 20-tick window; warns the player, alerts admins, kicks at the hard limit |
| `auto-smelt` | `playerBreakBlock` | ore drops smelt to ingots, XP orbs, bonus items; adaptive item radius by player count |
| `axe` | `playerBreakBlock` | tree felling in a tick-sliced job queue (max 4 jobs, 16 logs, 67 leaves) |
| `block-interact-guard` | `entitySpawn`, `playerInteractWithBlock` | blocks denylisted containers, doors and spectator access |
| `enchant` | `playerHotbarSelectedSlotChange` | auto Efficiency IV on pickaxes/shovels, with a lore marker |
| `fishing-hod` | `projectileHitEntity` | fishing hook knockback and cast sound |
| `item-consume-effects` | `itemCompleteUse` | cooked food gives regeneration |
| `item-pickup` | `entityItemPickup` | raw ore pickup becomes the smelted item (queued, max 32) |
| `knockback` | `entityHurt` | custom hit knockback with a 2-tick throttle per victim |
| `plate-knockback` | `pressurePlatePush` | strong launch from a pressure plate in the view direction, cycled sounds |
| `projectile-hit-sounds` | `projectileHitEntity` | hit sound per projectile type |
| `tnt-instant` | `playerPlaceBlock` | TNT ignites at once, 2-tick per-player cooldown, 8 per tick global |

`plate-knockback` has no `Service.js`. Its `Model.js` holds the constants and the
Controller applies the effect directly.

---

## 8. Shared infrastructure

| Module | Purpose | Key API |
|---|---|---|
| `Util.js` | re-exports error helpers, dimensions, knockback, UTF-8 size checks, `runEventHandlers`, toasts, object pools, game-mode setters | `runEventHandlers`, `getOverworld`, `fitsUtf8ByteLimit` |
| `ErrorHandler.js` | one place for error policy | `safeTask`, `tryCatch`, `tryAsync`, `handleAsync`, `assert`, `UhcError`, `logError`, `logWarn` |
| `Debug.js` | opt-in debug tools with console fallbacks | `setDebugEnabled`, `debugTable`, `createTestRunner` |
| `CacheRegistry.js` | central registry of TTL caches | `register`, `cleanupAll(tick)`, `purgePlayer(id)` |
| `LRUMap.js` | bounded Map with TTL | `get/set/delete`, `cleanup(tick)` |
| `OpQueue.js` | FIFO queue with a head index (O(1) `shift`) | `push`, `shift`, `take(n)`, `at(i)`, `drain` |
| `MessageBatcher.js` | batches player messages, sounds, titles per tick | `enqueuePlayerMessage`, `enqueueBroadcast`, `enqueuePlayerSound` |
| `AddEffectBatcher.js` | batches add/remove effect calls | `enqueueAddEffect`, `enqueueRemoveEffect` |
| `BatchPlayers.js` | walks a player list across ticks | `batchPlayers(players, step, opts)` |
| `State_Queue.js` | item vacuum and death batch flags | `setItemVacuumRunning`, `enqueueDeath` |
| `MenuRouter.js` | named menu registry (no `ui/` imports elsewhere) | `setNav`, `go` |
| `components/Cooldown.js` | repeat-call guard per key | `Cooldown(ticks, map)` |
| `components/SoundCycle.js` | cycles a sound list | `createSoundCycle(sounds)` |
| `components/HeldItem.js` | wears the held item and plays the break sound | `wearHeldItem` |

`Util.js` is the compatibility surface: it re-exports `ErrorHandler.js` so old
imports keep working.

---

## 9. Commands

`commands/CustomCommands.js` keeps a `CommandMap` object. `HandlerCustomCommands`
walks the map inside `system.beforeEvents.startup` and registers each command.
The callback returns `Success` at once and runs the handler in `system.run(...)`
inside `try/catch`, so a command never throws into the engine.

| Command | Permission | Handler | Effect |
|---|---|---|---|
| `addon:uhcsetup` | GameDirectors | `uhcCommands.uhcSetup` | load structure `uhc1`, ticking areas, gamerules, spawn NPC |
| `addon:uhcstart` | GameDirectors | `uhcStart` | spread players, start timer, enable PVP |
| `addon:uhcend` | GameDirectors | `uhcEnd` | end match, clear effects, restore gamerules |
| `addon:uhcreset` | GameDirectors | `uhcReset` | reset match data and inventories, spawn NPC |
| `addon:tpa` | Any | `teleport.tpa` | teleport request menu |
| `addon:gui` | GameDirectors | `openMainMenu` | open the main menu |
| `addon:check` | GameDirectors | `cacheCommands.uhcCheck` | print runtime cache sizes |
| `addon:db` | GameDirectors | `dbCommands.uhcDb` | print DP sizes and scoreboard counts |
| `addon:clear` | GameDirectors | `uhcClear` | clear match caches, keep lifetime stats |
| `addon:clearall` | GameDirectors | `uhcClearAll` | clear all caches including stats |

The four lifecycle commands share one mutex in `commands/lifecycle.js`
(`beginLifecycle` / `endLifecycle`). While one runs, the others reply "Busy".

`commands/playerUtil.js` wraps `batchPlayers` for command paths.
`commands/confirmAction.js` holds the yes/no confirm flow.

---

## 10. UI and MenuRouter

`shared/MenuRouter.js` is a `Map` of name → function. A UI module registers
itself at load:

| Name | Registered by | Opens |
|---|---|---|
| `main` | `ui/menu/MenuMain.js` | main menu (team, features, credits, ranks, admin) |
| `team` | `ui/team/TeamActionsUI.js` | team picker and list |
| `admin` | `ui/menu/MenuAdmin.js` | admin menu |
| `teleport` | `ui/menu/MenuTeleport.js` | teleport menu |
| `credits`, `features`, `ranks` | `ui/menu/MenuInfo.js` | info pages |
| `rank` | `ui/rank/RankUI.js` | rank page |
| `revive` | `ui/revive/ReviveUI.js` | revive target picker |

`MenuAdminForms.js` is a helper for admin forms, not a menu entry.
`go()` catches sync and async errors, so a form failure cannot break a command.

---

## 11. Data and state

Three storage types:

1. **In-memory caches** — the fast path, lost on restart.
   Keyed by `player.id` (string), never by the player object.
   `features/cache/State_Cache.js` and `features/team/State_Team.js` are the owners.
   TTL caches register in `shared/CacheRegistry.js` and are cleaned every 100 ticks.
2. **Dynamic Properties** — survives restart.
   - world: `uhc_teamStats`, `uhc_playerStats`, `uhc_ranks`
   - player: `uhcrun:team`
   Size limit `DP_SIZE_LIMIT = 900000` bytes per key. Use
   `fitsUtf8ByteLimit()` before a write.
3. **Scoreboard** — objective `uhcBoard` plus kill/death objectives.
   `features/stats/ScoreboardManager.js` owns the objective objects.

Player stats are **not** deleted on leave. The in-memory `playerStats` map is the
source of truth that the next save serializes. Only `addon:clearall` resets it.

---

## 12. Runtime flows

### Match start

```
player: /addon:uhcstart
  commands/CustomCommands handler
    → system.run
      → uhcCommands.uhcStart
        → beginLifecycle('start')
          → MatchManager.startGameUhc
              MatchTeleport spread players (batchPlayers)
              TeamActions.playerSetupApplyStartState (tags, effects)
              MatchManager.gameLoopRun (interval)
          → endLifecycle('start')
```

### Death

```
entityDie → HandlerOnDeath (TeamManager)
   → DeathManager records death location, updates stats
   → CacheManager.removePlayerFromAliveRuntimeState
   → KillAnnouncer / LeaderboardManager refresh
   → revive stays possible through itemUse → HandlerRevive
```

### Block break

```
beforeEvents.playerBreakBlock → BorderManager.handlePlayerBreakBlock (cancel if locked)
playerBreakBlock → auto-smelt Service → axe Service (tree job queue)
```

### Message delivery

Game code never calls `player.sendMessage` in a tight loop. It calls
`enqueuePlayerMessage` / `enqueueBroadcast` / `enqueuePlayerSound`. The batcher
flushes the queue once per tick and merges duplicate payloads. This protects the
watchdog when many players get the same message.

### Periodic maintenance

`system-runInterval.js`:

- every 100 ticks: `cacheRegistry.cleanupAll(system.currentTick)`, then
  `purgeOrphanInventoryCache()`
- every 200 ticks: `handlerHit` (drops stale hit records)

---

## 13. Performance rules in the code

These rules are already implemented. Keep them when you add code.

| Rule | Where |
|---|---|
| Spread player work across ticks | `shared/BatchPlayers.js` |
| Batch messages, sounds, titles, effects | `shared/MessageBatcher.js`, `AddEffectBatcher.js` |
| O(1) queue removal | `shared/OpQueue.js` |
| Bounded caches with TTL | `shared/LRUMap.js` + `CacheRegistry.js` |
| Cap work per tick in tree felling and border fill | `plugin/axe`, `features/block-filler` |
| Adaptive scan radius by player count | `plugin/auto-smelt/Model.js` |
| Throttle repeated calls per key | `shared/components/Cooldown.js` |
| Cache big lists and rebuild only on change | `aliveTeamDirty`, `renderCache` in border/leaderboard |
| Keep custom command bodies out of the command thread | `system.run` in `CustomCommands.js` |

Measured guards in tests: `main.js` cold load under 1200 ms, 54-player tick
under 100 ms (`test/unit/mainload.test.js`, `test/unit/player54.test.js`).

---

## 14. How to extend

**New world event**

1. Create `events/world-<eventName>.js` with a `handlers` array and
   `runEventHandlers(handlers, event)`.
2. Add the import to `main.js`.
3. Add a case to `test/unit/events-wiring.test.js` and `events-null.test.js`.

**New gameplay rule**

1. Create `plugin/<name>/` with `Model.js`, `Service.js`, `Controller.js`.
2. Register TTL caches in `events/system-runInterval.js`.
3. Clean player state in the Controller's `onPlayerLeave`.
4. Call it from an event file (Controller), not from another Service.

**New menu**

1. Create the form module under `ui/<area>/`.
2. Call `setNav('name', openFn)` at module load.
3. Import the file in `main.js`.
4. Open it from anywhere with `go(player, 'name')`.

**New command**

1. Write the handler in `commands/*.js`. Use `beginLifecycle` if it changes the match.
2. Add an entry to `CommandMap` in `commands/CustomCommands.js`.

**New config value**

1. Put it in `constants/game.js` as a frozen object entry.

---

## 15. Checks

No build, lint or format step exists. Use these:

```
node test/unit.js        # unit tests, no game needed
node test/apicheck.js    # gameRules and enum names vs @minecraft/server typings
node test/flowchart.js   # import graph: 130 files, 572 edges
node test/structure.js behavior_packs/uhcrun-b/scripts
```

BDS caches ES modules in memory. Restart the server after a script change.
`/reload` is not reliable.
