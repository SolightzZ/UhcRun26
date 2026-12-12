# IMPLEMENTATION.md — UHCRun scripts

How the code in `behavior_packs/uhcrun-b/scripts/` is written today: every file,
its exports, the constants that control behavior, and the concrete steps for a
change. `ARCHITECTURE.md` shows the layers and `DESIGN.md` shows the reasons.
This file is the reference you keep next to the editor.

All facts below come from the source at the time of writing (130 `.js` files,
11,858 lines).

---

## 1. Runtime and loading

| Item | Value |
|---|---|
| Entry | `behavior_packs/uhcrun-b/scripts/main.js` |
| Manifest header | `26BETA07`, pack version `1.0.7` |
| `min_engine_version` | `1.26.70` |
| `@minecraft/server` | `2.13.0-beta` (module version, from manifest) |
| `@minecraft/server-ui` | `2.5.0-beta` |
| Build step | none |
| Reload | restart the server (`/reload` is not reliable) |

`main.js` contains only imports. Order:

1. `events/system-runInterval.js`
2. `events/system-startup.js`
3. 18 `events/world-*.js`
4. `ui/menu/MenuAdmin.js`, `MenuInfo.js`, `MenuMain.js`, `MenuTeleport.js`,
   `ui/rank/RankUI.js`, `ui/revive/ReviveUI.js`, `ui/team/TeamActionsUI.js`

`MenuAdminForms.js` is imported by `MenuAdmin.js`, not by `main.js`.

### Deploy

1. Put `behavior_packs/uhcrun-b/` and `resource_packs/uhcrun-r/` in the world.
2. `world_behavior_packs.json` and `world_resource_packs.json` need version
   `[1, 0, 7]`.
3. Run `addon:uhcsetup` in game.

---

## 2. Code conventions (as used in the files)

- ES modules, `.js` extension in every relative import.
- 3-space indentation. Single quotes. Semicolons.
- Line endings are mixed CRLF and LF. Keep the file's existing style.
- Singletons: `export default new ClassName()`. Stateless helpers are named
  exports.
- `const X = Object.freeze({...})` for config; `new Map()` / `new Set()` for
  lookup; arrays for ordered small lists.
- Comments mix English and Thai. They explain a reason, not a restatement.
- Hot loops use indexed `for` with a cached length: `for (let i = 0, len = a.length; i < len; i++)`.
- No `forEach` in per-tick or per-player game paths.
- Every native call that can throw is wrapped in `try/catch` with a tag.
- Deferred work is wrapped with `safeTask(tag, fn)`.
- Player messages go through `MessageBatcher`, never a direct loop of
  `sendMessage`.
- A function that can see a player checks `player?.isValid` first.

---

## 3. File inventory

`L` is line count. `exports` lists public names; `default` means the module
exports one instance (`export default new X()`).

### 3.1 Root and constants

| File | L | Exports / role |
|---|---|---|
| `main.js` | 28 | none (imports only) |
| `constants/game.js` | 109 | `CONFIG`, `DP_SIZE_LIMIT`, `GLOBAL_BORDER_LIMIT`, `PLACE_BLOCK_LOCK_RADIUS`, `PVP_TICK_BASE`, `PVP_DELAY`, `REVIVE_MSG`, `TICKING_AREAS`, `MENU_MSG`, `TEAM_MENU`, `TEAMS`, `SPAWN_CONFIG` |
| `constants/leaderboard.js` | 55 | `MAX_PLAYERS`, `MAX_TEAMS`, `UI`, `NPCS`, `NPC_QUERY_OPTIONS`, `lbCache`, `resetCache`, `getRankColor`, `generateStatsHash` |

### 3.2 `events/` (20 files, adapters only, no exports)

| File | L | Event |
|---|---|---|
| `system-runInterval.js` | 36 | interval tasks + cache registration |
| `system-startup.js` | 16 | `beforeEvents.startup` + 3 `system.run` init tasks |
| `world-entityDie.js` | 10 | `entityDie` |
| `world-entityHitEntity.js` | 10 | `entityHitEntity` |
| `world-entityHurt.js` | 11 | `entityHurt` |
| `world-entityItemPickup.js` | 10 | `entityItemPickup` |
| `world-entitySpawn.js` | 10 | `entitySpawn` |
| `world-itemCompleteUse.js` | 10 | `itemCompleteUse` |
| `world-itemUse.js` | 10 | `itemUse` |
| `world-playerBreakBlock.js` | 10 | `beforeEvents.playerBreakBlock` |
| `world-playerBreakBlockAfter.js` | 11 | `playerBreakBlock` |
| `world-playerHotbarSelectedSlotChange.js` | 10 | `playerHotbarSelectedSlotChange` |
| `world-playerInteractWithBlock.js` | 11 | `beforeEvents.playerInteractWithBlock` |
| `world-playerInteractWithEntity.js` | 11 | `beforeEvents.playerInteractWithEntity` |
| `world-playerLeave.js` | 26 | `playerLeave` |
| `world-playerPlaceBlock.js` | 10 | `beforeEvents.playerPlaceBlock` |
| `world-playerPlaceBlockAfter.js` | 10 | `playerPlaceBlock` |
| `world-playerSpawn.js` | 28 | `playerSpawn` |
| `world-pressurePlatePush.js` | 10 | `pressurePlatePush` |
| `world-projectileHitEntity.js` | 11 | `projectileHitEntity` |

### 3.3 `commands/`

| File | L | Exports |
|---|---|---|
| `CustomCommands.js` | 97 | `HandlerCustomCommands` (walks `CommandMap`) |
| `uhcCommands.js` | 183 | `uhcSetup`, `uhcReset`, `uhcStart`, `uhcEnd` |
| `cacheCommands.js` | 39 | `uhcCheck`, `uhcClear`, `uhcClearAll` |
| `dbCommands.js` | 22 | `uhcDb` |
| `teleport.js` | 23 | `tpa` |
| `confirmAction.js` | 23 | `confirmAction` |
| `lifecycle.js` | 19 | `beginLifecycle`, `endLifecycle` |
| `playerUtil.js` | 80 | `batch`, `cmd`, `setupOrReset`, `end` |

### 3.4 `features/`

| File | L | Exports |
|---|---|---|
| `block-filler/BlockFiller.js` | 122 | default |
| `block-filler/BlockFillerConstants.js` | 18 | `MODE`, `END_SEQUENCE_STATE`, `BLOCK_CATEGORIES` |
| `block-filler/BlockFillerEndSequence.js` | 200 | default |
| `block-filler/BlockFillerFillQueue.js` | 216 | default |
| `block-filler/BlockFillerPatternEnqueue.js` | 115 | default |
| `block-filler/BlockFillerTaskBuilder.js` | 171 | default |
| `block-filler/BlockFillerUtil.js` | 212 | default |
| `border/BorderGuard.js` | 93 | default |
| `border/BorderManager.js` | 164 | default |
| `border/BorderParticle.js` | 224 | default |
| `border/BorderScoreboard.js` | 160 | default |
| `border/BorderShrink.js` | 123 | default |
| `border/BorderState.js` | 107 | `icons`, `MinecraftColor`, `CHECKPOINTS`, `borderEnd`, `borderColors`, `ticks`, `center`, `GameContext`, `ctx`, `renderCache`, `broadcast`, `getGameState` |
| `border/BorderWarningDamage.js` | 35 | default |
| `cache/CacheManager.js` | 208 | `clearTeamRuntimeState`, `rebuildTeamRuntimeState`, `refreshPlayerCaches`, `removePlayerFromRuntimeState`, `removePlayerFromAliveRuntimeState`, `getPlayerInventoryContainer`, `purgePlayerCacheOnLeave`, `dumpCacheInfo`, `clearRuntimeCaches`, `clearAllCachesIncludingStats` |
| `cache/ItemVacuum.js` | 41 | `enqueueItemVacuum` |
| `cache/State_Cache.js` | 21 | `playerTeamCache`, `playerCache`, `inventoryCache`, `uhcPlayerIds`, `isUHC`, `allPlayersCache`, `uhcPlayersCache`, `purgeOrphanInventoryCache` |
| `death/DeathManager.js` | 313 | `clearVacuumCarts`, `handleDeath`, `HandlerOnHurt` |
| `death/DeathUI.js` | 96 | `resolveDeathCause`, `getDeathDisplayInfo`, `sendDeathMessage` |
| `kill/HitTracker.js` | 96 | `hitRegistry`, `getRecentHitEntry`, `trackHit`, `handlerHit`, `resolveKiller` |
| `kill/KillAnnouncer.js` | 116 | `multiKill`, `killStreak`, `incrementPairHistory`, `handleMultiKill`, `handleKillStreak`, `handleFirstBlood`, `resetAnnouncer` |
| `leaderboard/LeaderboardData.js` | 136 | `clearLookupCache`, `getStats`, `getTeamText` |
| `leaderboard/LeaderboardFormat.js` | 99 | `buildTeamText`, `getPlayerText`, `getDeathsText` |
| `leaderboard/LeaderboardManager.js` | 158 | `renderBoard`, `updateLeaderboard`, `refreshLeaderboard`, `spawnLeaderboardNPC`, `HandlerCancelNPC` |
| `match/MatchManager.js` | 605 | default |
| `match/MatchTeleport.js` | 352 | default |
| `match/MatchVictory.js` | 68 | default |
| `match/State_Game.js` | 64 | `isGameRunning`, `setGameRunningState`, `HIT_TIMEOUT_TICKS`, `MULTI_TIMEOUT_TICKS`, scoreboard objects + setters, `statsDirty`, `statsSaveTask`, `firstBloodDone`, `countdownRunning` |
| `rank/RankData.js` | 369 | `RANK_SCHEMA_VERSION`, `flushIfDirty`, `getRankSnapshot`, `mergePlayerStats`, `recordPlacement`, `recordGamesPlayed`, `recordSurvivedLast`, `recordWin`, `getAllPlayersSorted`, `getTeamsSorted`, `getTeamKillStats`, `getPlayerKillStats`, `getPlayerDeathStats` |
| `rank/RankTiers.js` | 34 | `calcKD`, `getRankTier`, `calcPlacementPoints` |
| `revive/ReviveCooldown.js` | 24 | `notifyReviverCooldown` |
| `revive/ReviveManager.js` | 198 | `tryStartRevive`, `cancelReviveForPlayer` |
| `revive/ReviveSession.js` | 132 | default |
| `revive/ReviveUtil.js` | 101 | `resolvePlayer`, `hasReviveItem`, `removeOneReviveItem`, `sendReviveTeamActionBar`, `getDeadPlayersInTeam` |
| `revive/State_Revive.js` | 31 | `REVIVE_ITEM_ID`, `REVIVE_DURATION_TICKS`, `REVIVE_COOLDOWN_TICKS`, `REVIVE_CANCEL_MOVE_DISTANCE`, `REVIVE_ACTIONBAR_INTERVAL`, session maps, `setReviveIntervalId`, `stopReviveTickIfIdle`, `clearAllReviveRuntime` |
| `stats/DbGauge.js` | 144 | `buildDbReport` |
| `stats/ScoreboardManager.js` | 34 | `ensureObjective`, `refreshScoreboardUI` |
| `stats/StatsManager.js` | 291 | `SCORE_NAME_PREFIX`, `scoreboardName`, `stripScoreNamePrefix`, `mergeLegacyStatNames`, `setStatScore`, `recordPlayerName`, `recordScoreboardId`, `resolveParticipantName`, `clearStatsScoreboards`, `resetAllStats`, `scheduleSaveStats`, `flushStatsNow`, `STATS_SCHEMA_VERSION`, `serializeStatsPayload`, `pruneEmptyStats` |
| `team/State_Team.js` | 53 | `TEAM_LOOKUP`, `TEAM_INDEX_MAP`, `teamPlayerIndex`, `teamStats`, `playerStats`, `deathLocation`, `getTeamCount`, `addToTeamIndex`, `removeFromTeamIndex`, `setTeamStats`, `setPlayerStats`, `clearPlayerStats`, `setDeathLocation`, `deleteDeathLocation`, `clearDeathLocations`, `aliveTeamDirtyHandler`, `setAliveTeamDirtyHandler` |
| `team/TeamActions.js` | 372 | `getTotalTeamPlayers`, `getTeamPlayerCount`, `getCachedPlayers`, `getPlayerTeam`, `setTeam`, `joinTeam`, `leaveTeam`, `clearAllTeams`, `resetStatePreserveTeams`, `getPlayersByTeam`, `playerSetupAddItems`, `playerSetupClearEffects`, `playerSetupApplyEndState`, `playerSetupApplyStartState`, `playerSetupClearItemsKeepCompass` |
| `team/TeamManager.js` | 301 | `showVictoryMessage`, `HandlerOnDeath`, `HandlerOnSpawn`, `HandlerOnLeave`, `HandlerRevive`, `HandlerStartupTeam`, `HandlerStartupStats` |
| `team/TeleportManager.js` | 96 | `AdminTeleport`, `playerTeleport`, `teleportToSpawn`, `getOtherUhcPlayers`, `teleportGetAllPlayers` |

### 3.5 `plugin/`

| File | L | Exports |
|---|---|---|
| `anticheat-cps/Controller.js` | 57 | default |
| `anticheat-cps/Model.js` | 37 | default |
| `anticheat-cps/Service.js` | 61 | default |
| `auto-smelt/Controller.js` | 24 | default |
| `auto-smelt/Model.js` | 118 | default |
| `auto-smelt/Service.js` | 353 | `isValidTool`, default |
| `axe/Controller.js` | 23 | default |
| `axe/Model.js` | 60 | default |
| `axe/Service.js` | 360 | default |
| `block-interact-guard/Controller.js` | 39 | default |
| `block-interact-guard/Model.js` | 32 | default |
| `block-interact-guard/Service.js` | 32 | default |
| `enchant/Controller.js` | 41 | default |
| `enchant/Model.js` | 32 | default |
| `enchant/Service.js` | 24 | default |
| `fishing-hod/Controller.js` | 37 | default |
| `fishing-hod/Model.js` | 11 | default |
| `fishing-hod/Service.js` | 16 | default |
| `item-consume-effects/Controller.js` | 16 | default |
| `item-consume-effects/Model.js` | 24 | default |
| `item-consume-effects/Service.js` | 31 | default |
| `item-pickup/Controller.js` | 10 | default |
| `item-pickup/Model.js` | 18 | default |
| `item-pickup/Service.js` | 93 | default |
| `knockback/Controller.js` | 20 | default |
| `knockback/Model.js` | 12 | default |
| `knockback/Service.js` | 25 | default |
| `plate-knockback/Controller.js` | 18 | default |
| `plate-knockback/Model.js` | 17 | default |
| `projectile-hit-sounds/Controller.js` | 24 | default |
| `projectile-hit-sounds/Model.js` | 13 | default |
| `projectile-hit-sounds/Service.js` | 41 | default |
| `tnt-instant/Controller.js` | 16 | default |
| `tnt-instant/Model.js` | 17 | default |
| `tnt-instant/Service.js` | 45 | default |

### 3.6 `shared/`

| File | L | Exports |
|---|---|---|
| `AddEffectBatcher.js` | 108 | `enqueueAddEffect`, `enqueueAddEffectToPlayers`, `enqueueRemoveEffect`, `clearQueues` |
| `BatchPlayers.js` | 45 | `batchPlayers` |
| `CacheRegistry.js` | 54 | default (singleton registry) |
| `Debug.js` | 284 | `setDebugEnabled`, `isDebugEnabled`, `debugLog`, `debugInfo`, `debugWarn`, `debugError`, `debugTable`, `debugGroup`, `debugCount`, `debugCountReset`, `debugTime`, `debugTimeEnd`, `debugTrace`, `debugAssert`, `createTestRunner`, `SLOW_TICK_MS`, `warnSlowTick` |
| `ErrorHandler.js` | 205 | `UhcError`, `isUhcError`, `toError`, `describeError`, `logError`, `logWarn`, `assert`, `rethrow`, `tryCatch`, `propagate`, `handleAsync`, `tryAsync`, `safeTask` |
| `LRUMap.js` | 64 | `LRUMap` |
| `MenuRouter.js` | 31 | `setNav`, `go` |
| `MessageBatcher.js` | 291 | `enqueueBroadcast`, `enqueuePlayerBroadcast`, `enqueuePlayerActionBar`, `enqueuePlayerMessage`, `enqueuePlayerSound`, `enqueuePlayerTitle`, `enqueuePlayerSetActionBar`, `enqueueDimensionSound`, `clearQueues` |
| `OpQueue.js` | 103 | `OpQueue` |
| `ShowForm.js` | 20 | `showForm` |
| `State_Queue.js` | 28 | `itemVacuumQueue`, `itemVacuumRunning`, `setItemVacuumRunning`, `deathQueue`, `deathBatchRunning`, `setDeathBatchRunning`, `enqueueDeath` |
| `Util.js` | 203 | constants (`COMPASS_ITEM`, `SND_BASS`, `SND_PLING`, `TEX_*`, `KB`) + `getOverworld`, `getSafeDimension`, `normalizeXZ`, `applyKnockbackXZ`, `applyKnockbackFromView`, `applyKnockbackFromDelta`, `stripColors`, `utf8ByteLength`, `fitsUtf8ByteLimit`, `randomInt`, `isValidEntity`, `runEventHandlers`, `dynamicToast`, `createLoc`, `freeLoc`, `createItemQueryOptions`, `setSurvival`, `setAdventure`, `setSpectator`, `nowMs` |
| `components/Cooldown.js` | 41 | `Cooldown` (`ready`, `start`, `remaining`, `clear`) |
| `components/HeldItem.js` | 59 | `getHeldItem`, `wearHeldItem` |
| `components/SoundCycle.js` | 23 | `createSoundCycle` |

### 3.7 `ui/`

| File | L | Exports | Menu name |
|---|---|---|---|
| `menu/MenuAdmin.js` | 220 | `AdminMenu` | `admin` |
| `menu/MenuAdminForms.js` | 250 | `Managements`, `clearTeams`, `playerLists`, `killList` | helper |
| `menu/MenuInfo.js` | 97 | `Credits`, `Features`, `Ranks` | `credits`, `features`, `ranks` |
| `menu/MenuMain.js` | 56 | `openMainMenu` | `main` |
| `menu/MenuTeleport.js` | 194 | `showTeleportForm` | `teleport` |
| `rank/RankUI.js` | 238 | `openRankMenu` | `rank` |
| `revive/ReviveUI.js` | 71 | `openReviveFlow` | `revive` |
| `team/TeamActionsUI.js` | 104 | `openTeamMenu` | `team` |

---

## 4. Concrete constants

### 4.1 `constants/game.js`

| Name | Value |
|---|---|
| `CONFIG.maxTotalPlayers` | 54 |
| `CONFIG.adminTag` / `uhcTag` | `admin` / `uhc` |
| `CONFIG.key` | `uhcrun:team` |
| `DP_SIZE_LIMIT` | 900000 |
| `GLOBAL_BORDER_LIMIT` | 500 |
| `PLACE_BLOCK_LOCK_RADIUS` | 16 |
| `PVP_TICK_BASE` | 700, `PVP_DELAY` 20 |
| `SPAWN_CONFIG` | x 596, y 130, z 609; worldspawn `596 125 622`; structure `uhc1` at `569 100 569` |
| `TEAMS` | 9 teams (`team1`…`team9`), colour + dye icon |
| `TICKING_AREAS` | 10 `tickingarea add` commands |

### 4.2 Behaviour constants

| Area | Constant | Value |
|---|---|---|
| Revive | `REVIVE_DURATION_TICKS` | 160 (8 s) |
| | `REVIVE_COOLDOWN_TICKS` | 360 (18 s) |
| | cancel move distance | 1 block |
| | tick interval | 5 ticks |
| | action bar interval | 10 ticks |
| | item | `minecraft:player_head` |
| Death | death batch | 5, burst 10 when queue > 20 |
| | item vacuum move | 40 items per tick (rest on the next tick) |
| | item vacuum | 32 max queue, 3-tick gap between jobs |
| Match | `HIT_TIMEOUT_TICKS` | 160 (8 s) |
| | `MULTI_TIMEOUT_TICKS` | 320 (16 s) |
| Rank | save delay | 600 ticks; score cache TTL 20; schema v1 |
| Stats | save delay | 600 ticks (30 s); empty offline entries pruned first |
| Leaderboard | `MAX_PLAYERS` / `MAX_TEAMS` | 10 / 10; 3 NPCs; refresh delay 20, full update delay 40 |
| CPS | limits | 18 warn, 24 kick, 20-tick window, 24-hit buffer |
| Axe | caps | 16 logs, 67 leaves, 6 logs/tick, 18 leaves/tick, 400 scan blocks, 4 jobs, 50 queue, 3 per player, 2 apples max, 2 % apple chance |
| Auto-smelt | radius | 2.0 / 1.5 / 1.0 at 20 / 30 players |
| Enchant | | Efficiency level 4, 3-tick window |
| Knockback | | 2-tick window |
| Fishing | | knockback 1.25 / 0.38 |
| Plate | | knockback 0.35 / 1.2 |
| TNT | | 2-tick cooldown, 8 per tick |
| Messages | budget | 10 world messages, 16 player ops, 432 player calls, 16 action bars, 6 dimension sounds |

---

## 5. Subsystem implementation notes

### 5.1 Startup

`system-startup.js` registers commands, then queues three tasks with
`system.run(safeTask(...))`:

1. `renderBoard`
2. `HandlerStartupTeam`
3. `HandlerStartupStats`

`HandlerStartupStats` loads saved stats from Dynamic Properties.
`HandlerStartupTeam` fills `playerCache`, rebuilds team indexes and calls
`refreshScoreboardUI()`.

### 5.2 Commands

All four lifecycle commands open a `MessageFormData` confirm first
(`confirmAction`). `addon:db` has no confirm because it only reads.
`addon:check`, `addon:clear` and `addon:clearall` also confirm.

`uhcSetup` writes gamerules one by one, loads `structure uhc1 569 100 569`,
then calls `batch({ step: setupOrReset, budget: 3, onDone: endLifecycle('setup') })`.
`uhcStart` sets `daylock false`, calls `MatchManager.startGameUhc()`, then
flips gamerules. `uhcStart` leaves `pvp = false`; the game loop counts down at
3, 2 and 1 ticks before `PVP_TICK` (700 + 20) and then sets `pvp = true`.

`playerUtil.js` `batch()` is the thin wrapper over `shared/BatchPlayers.js`.
`cmd()` runs one command and logs failures.

### 5.3 Match

`MatchManager` is one class with slow, named methods. Group by prefix:

- `playerSetup*`: per-player start work (items, effects, release, unlock,
  particles, display)
- `gameLoop*`: tick work (`run`, `world`, `playersTick`, `handleWorldStart`)
- `handle*`: entry from events (`handlePlayerSpawn`, `handlePlayerLeave`)
- `triggerVictory*` / `startEndCountdown`: victory path
- `startGameUhc`, `endGameUhc`, `resetGameUhc`: public lifecycle
- `cleanup*`, `reset*`, `restore*`: teardown helpers

`MatchTeleport` handles scatter. Two phases: leaders teleport to Y 200 (chunk
preload), then team members teleport one every 3 ticks with up to 3 retries.
`safeYCache` holds at most 256 entries. `prepare()` aborts pending queues.

### 5.4 Team

`TeamActions` writes membership: DP `uhcrun:team`, tag, `playerTeamCache`,
`teamPlayerIndex`, nametag and stats. Nametag writes are coalesced: a dirty set
plus a 1-tick `runTimeout`.

`TeamManager` is the event side: spawn, leave, death, revive item use, startup,
victory message.

### 5.5 Death and kill

`HandlerOnHurt` records the last hit (`trackHit`) with cause and attacker.
`handlerHit` clears stale hits every 200 ticks. `handleDeath`:

1. cancel revive
2. resolve killer and cause
3. remove alive state, set death location, spectator, particles
4. schedule deferred loot vacuum (1 tick) and conduit effect (20 ticks)
5. update player/team stats and rank data
6. show death message through the batch queue

`DeathUI` resolves the death cause text. `KillAnnouncer` handles first blood,
multi-kill and streak.

### 5.6 Revive

`ReviveManager` keeps two maps: `reviveSessions` (target id → session) and
`reviverSessions` (reviver id → target id). One shared `runInterval` at 5 ticks
runs while a session exists; it stops when the map is empty. `ReviveSession.tick()`
cancels when the reviver moves more than 1 block or any check fails: reviver not
alive, no revive item, target not dead, different team, no death location, or a
different dimension. On success the reviver loses one `player_head`, the target
teleports to the reviver, gets survival, tags and effects, and both are
announced.

### 5.7 Border

`BorderState.ctx` is the single state object. `BorderManager` delegates to
focused modules: `BorderShrink`, `BorderParticle`, `BorderScoreboard`,
`BorderWarningDamage`, `BorderGuard`. `resetContext` copies keys from a fresh
`GameContext()` into the same object, so imports of `ctx` stay valid.

Shrink timing uses `SHRINK_CONFIG` rows keyed by the current radius; the lookup
caches only the last matching row.

### 5.8 Block filler

`BlockFiller` is a facade over four modules. `mainTick` drains the fill queue,
the retry queue and layered tasks, then stops the loop when all are empty. Any
error triggers `fillReset()`.

`BlockFillerTaskBuilder` builds pattern tasks (`pattern_1`, `pattern_2`,
`pattern_3`) from segments. `BlockFillerEndSequence` runs the staged endgame;
`shouldAdvanceEndSequence` waits for pending fill work.

### 5.9 Stats and rank

`StatsManager` owns scoreboard participant names (`SCORE_NAME_PREFIX`) and the
save. Save path: `scheduleSaveStats()` → dirty flag → `runSaveStats()` →
`flushStatsNow()` → `serializeStatsPayload()` → size guard → `setDynamicProperty`.

`RankData` owns `uhc_ranks`. It loads lazily, sanitises every entry on load,
bumps a revision on every write, and debounces saves by 600 ticks. Derived lists
are cached per revision; scoreboard-backed lists also have a 20-tick TTL.

### 5.10 Leaderboard

`LeaderboardManager` finds NPCs by tag (`lb:teams`, `lb:players`, `lb:deaths`).
`updateNpcText` skips an NPC whose text did not change. Render requests merge:
a pending task absorbs new requests and refreshes player caches if any request
asked for it.

### 5.11 Caches

`CacheManager` owns refresh and removal. `refreshPlayerCaches` rebuilds
`allPlayersCache`, `uhcPlayersCache`, `playerCache` and team indexes.
Removal has three levels:

- `removePlayerFromRuntimeState`: team index + team cache
- `removePlayerFromAliveRuntimeState`: also drops from alive list
- `purgePlayerCacheOnLeave`: full purge, then `cacheRegistry.purgePlayer(id)`

`purgePlayerCacheOnLeave` keeps `playerStats` on purpose.

### 5.12 UI

Forms are built inline with builder chains (`.title().body().button1()`), then
`.show(player).then(...)`. Every flow returns to a named menu with `go`.
`MenuTeleport` handles random teleport and all-player teleport, and blocks
teleport during a running match for UHC players.

---

## 6. Known code quirks

These exist in the source. Do not copy them into new code.

- `ReviveManager.tryStartRevive` checks `reviver?.isValid` twice at the top.
- `MatchTeleport` imports from `features/border/BorderState.js` twice, once for
  `ctx` and once for `center`, `MinecraftColor`.
- `kill/HandlerOnDeath` (TeamManager) and `DeathManager.handleDeath` both take
  part in the death flow; read both before you change death behavior.
- `RankData.getRankSnapshot` reads the DP again after `loadRankData`, so it can
  report a stored size that is older than the in-memory data.
- Some files use CRLF and some use LF. A full-file rewrite changes every line in
  `git diff`. Prefer targeted edits.
- `validateReviveStart` is declared after its caller. This works because
  function declarations hoist. Keep it if you edit nearby code.
- `constants/leaderboard.js` computes `NPC_QUERY_OPTIONS` from the average of
  the three NPC positions with `maxDistance: 10`. Moving an NPC out of that
  range hides it from the query.

---

## 7. Checks

```
node test/unit.js        # unit tests with a @minecraft/server mock
node test/apicheck.js    # gameRules + enum member names
node test/flowchart.js   # import graph
node test/api.js --list  # installed @minecraft typings
```

`node test/apicheck.js` covers two things only: `gameRules.<name>` properties
and `<Enum>.<Member>`. It does not check method names.

Restart the server after a script change. The engine keeps ES modules in
memory.
