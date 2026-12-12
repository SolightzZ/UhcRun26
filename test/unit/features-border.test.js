import test from 'node:test';
import assert from 'node:assert/strict';

import { __test } from './mock/minecraft-server.js';
import { makePlayer } from './support.js';

import { refreshPlayerCaches } from '../../behavior_packs/uhcrun-b/scripts/features/cache/CacheManager.js';
import { playerTeamCache, uhcPlayerIds } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';
import { END_SEQUENCE_STATE } from '../../behavior_packs/uhcrun-b/scripts/features/block-filler/BlockFillerConstants.js';
import {
   CHECKPOINTS,
   GameContext,
   borderColors,
   borderEnd,
   ctx,
   getGameState,
   icons,
   MinecraftColor,
   renderCache,
} from '../../behavior_packs/uhcrun-b/scripts/features/border/BorderState.js';
import BorderGuard from '../../behavior_packs/uhcrun-b/scripts/features/border/BorderGuard.js';
import BorderManager from '../../behavior_packs/uhcrun-b/scripts/features/border/BorderManager.js';
import BorderScoreboard from '../../behavior_packs/uhcrun-b/scripts/features/border/BorderScoreboard.js';
import BorderShrink from '../../behavior_packs/uhcrun-b/scripts/features/border/BorderShrink.js';
import BorderWarningDamage from '../../behavior_packs/uhcrun-b/scripts/features/border/BorderWarningDamage.js';

function resetCtx(patch = {}) {
   Object.assign(ctx, GameContext(), patch);
}

function setUhcPlayers(players) {
   __test.worldPlayers.length = 0;
   for (const player of players) __test.worldPlayers.push(player);
   refreshPlayerCaches();
}

test('border state reports the game phase icon', () => {
   resetCtx({ isRunning: false });
   assert.equal(getGameState(ctx), icons.Hourglass);

   resetCtx({ isRunning: true, uhcTick: 10 });
   assert.equal(getGameState(ctx), '?');

   resetCtx({ isRunning: true, uhcTick: 40, pvpEnabled: false });
   assert.equal(getGameState(ctx), icons.shield);

   resetCtx({ isRunning: true, uhcTick: 40, pvpEnabled: true, nextShrinkIndex: 1 });
   assert.equal(getGameState(ctx), icons.Sword);

   resetCtx({ isRunning: true, uhcTick: 40, pvpEnabled: true, nextShrinkIndex: CHECKPOINTS.length });
   assert.equal(getGameState(ctx), '?');
});

test('border shrink config is picked from the first matching checkpoint', () => {
   resetCtx();
   assert.equal(BorderShrink.borderManagerGetShrinkDuration(500), 80);
   assert.equal(BorderShrink.borderManagerGetRestTime(500), 90);
   assert.equal(BorderShrink.borderManagerGetShrinkDuration(120), 60);
   assert.equal(BorderShrink.borderManagerGetShrinkDuration(40), 40);
   assert.equal(BorderShrink.borderManagerGetShrinkDuration(16), 40);
   assert.equal(BorderShrink.borderManagerGetShrinkDuration(3), 20);
   assert.equal(BorderShrink.borderManagerGetShrinkDuration(0), 20);

   const first = BorderShrink.lookupShrinkConfig(500);
   assert.equal(BorderShrink.lookupShrinkConfig(500), first, 'repeat lookups use the cache');
   assert.notEqual(BorderShrink.lookupShrinkConfig(100), first, 'a new target reloads the cache');
});

test('border radius clamps to the smallest checkpoint and syncs bounds', () => {
   resetCtx({ wbBounds: null, borderRadius: CHECKPOINTS[0] });

   BorderShrink.borderManagerSetRadius(120);
   assert.equal(ctx.borderRadius, 120);
   assert.deepEqual(ctx.wbBounds, [120, -120, -120, 120]);

   BorderShrink.borderManagerSetRadius(1);
   assert.equal(ctx.borderRadius, borderEnd, 'radius never goes below the last checkpoint');

   assert.equal(BorderShrink.borderManagerIsOutside(121, 0), true);
   assert.equal(BorderShrink.borderManagerIsOutside(0, 0), false);

   ctx.wbBounds = null;
   assert.equal(BorderShrink.borderManagerIsOutside(9999, 9999), false, 'no bounds means no limit');
});

test('border tick shrink interpolates and clears the target at the end', () => {
   resetCtx({
      borderRadius: 100,
      startRadius: 100,
      targetRadius: 50,
      shrinkStartTick: 0,
      shrinkDuration: 10,
      uhcTick: 5,
      wbBounds: null,
   });

   BorderShrink.borderManagerTickShrink();
   assert.equal(ctx.borderRadius, 75);
   assert.equal(ctx.targetRadius, 50);

   ctx.uhcTick = 10;
   BorderShrink.borderManagerTickShrink();
   assert.equal(ctx.borderRadius, 50);
   assert.equal(ctx.targetRadius, null);
   assert.equal(ctx.currentBorderColor, borderColors.blue);
});

test('border apply shrink starts one shrink and refuses without players', (t) => {
   t.after(() => {
      setUhcPlayers([]);
      __test.reset();
   });
   resetCtx({ borderRadius: 500, nextShrinkIndex: 1, nextShrinkTick: 100, uhcTick: 100, targetRadius: null, wbBounds: null });

   BorderShrink.borderManagerApplyShrink();
   assert.equal(ctx.targetRadius, null, 'no players means no shrink');

   setUhcPlayers([makePlayer({ id: 'border-1', hasTag: (tag) => tag === 'uhc' })]);

   BorderShrink.borderManagerApplyShrink();
   assert.equal(ctx.targetRadius, CHECKPOINTS[1]);
   assert.equal(ctx.nextShrinkIndex, 2);
   assert.equal(ctx.startRadius, 500);
   assert.equal(ctx.shrinkDuration, BorderShrink.borderManagerGetShrinkDuration(CHECKPOINTS[1]));
   assert.equal(ctx.nextShrinkTick, ctx.shrinkStartTick + ctx.shrinkDuration + BorderShrink.borderManagerGetRestTime(CHECKPOINTS[1]));

   ctx.targetRadius = null;
   ctx.nextShrinkIndex = CHECKPOINTS.length;
   BorderShrink.borderManagerApplyShrink();
   assert.equal(ctx.targetRadius, null, 'no checkpoint left');
});

test('border guard cancels actions outside the global and match limits', (t) => {
   t.after(() => {
      setUhcPlayers([]);
      resetCtx({ isRunning: false, wbBounds: null });
   });
   resetCtx({ isRunning: true, borderRadius: 100, wbBounds: [100, -100, -100, 100], endSeqState: 0 });
   uhcPlayerIds.add('guard-1');
   const player = makePlayer({ id: 'guard-1' });

   assert.equal(BorderGuard.isOutsideGlobalLimit({ location: { x: 501, y: 64, z: 0 } }, player), true);
   assert.equal(BorderGuard.isOutsideGlobalLimit({ x: 0, z: 0 }, player), false);
   assert.equal(BorderGuard.isOutsideGlobalLimit({ location: { y: 64 } }, player), false);

   assert.equal(BorderGuard.shouldCancelBorderAction(player, { x: 101, z: 0 }), true);
   assert.equal(BorderGuard.shouldCancelBorderAction(player, { x: 0, z: 0 }), false);
   assert.equal(BorderGuard.shouldCancelBorderAction(makePlayer({ id: 'other' }), { x: 101, z: 0 }), false);

   const ev = { player, block: { x: 900, z: 0 }, cancel: false };
   assert.equal(BorderGuard.handleBorderAction(ev, ev.block), true);
   assert.equal(ev.cancel, true);

   assert.equal(BorderGuard.shouldLockPlaceBlock(player), false, 'the border is still wide');
   ctx.borderRadius = 10;
   assert.equal(BorderGuard.shouldLockPlaceBlock(player), false, 'the end sequence has not started');
   ctx.endSeqState = END_SEQUENCE_STATE.PATTERN1;
   assert.equal(BorderGuard.shouldLockPlaceBlock(player), true);

   const place = { player, block: { x: 101, z: 0 }, cancel: false };
   BorderGuard.handlePlayerPlaceBlock(place);
   assert.equal(place.cancel, true, 'placement outside the border is cancelled');
});

test('border warning damage scales with the distance outside and caps', () => {
   resetCtx({ borderRadius: 50 });
   const hits = [];
   const player = makePlayer({ location: { x: 0, y: 64, z: 0 }, applyDamage: (amount, cause) => hits.push({ amount, cause }) });

   BorderWarningDamage.borderManagerApplyDamage(player);
   assert.equal(hits.length, 0, 'inside the border takes no damage');

   player.location = { x: 51, y: 64, z: 0 };
   BorderWarningDamage.borderManagerApplyDamage(player);
   assert.equal(hits.length, 1);
   assert.equal(hits[0].amount, 0.2);
   assert.equal(hits[0].cause.cause, 'void');

   player.location = { x: 200, y: 64, z: 50 };
   BorderWarningDamage.borderManagerApplyDamage(player);
   assert.equal(hits[1].amount, 5, 'damage is capped at 5');

   BorderWarningDamage.borderManagerApplyDamage(makePlayer({ isValid: false }));
   BorderWarningDamage.borderManagerApplyDamage(makePlayer({ location: undefined }));
   assert.equal(hits.length, 2);
});

test('border scoreboard skips unchanged lines and updates the live label', (t) => {
   t.after(() => {
      playerTeamCache.clear();
      setUhcPlayers([]);
      __test.reset();
   });
   playerTeamCache.clear();
   playerTeamCache.set('sb-1', 'team1');

   BorderScoreboard.scoreboardInit();
   const obj = ctx.objective;
   assert.ok(obj, 'objective is installed');

   BorderScoreboard.scoreboardUpdateLine(obj, 0, 'hello');
   assert.equal(obj.getScore(BorderScoreboard.scoreboardMakeLineId('hello', 0)), 10);
   BorderScoreboard.scoreboardUpdateLine(obj, 0, 'hello');
   assert.equal(obj.getScores().length, 1, 'the same text is not written twice');
   BorderScoreboard.scoreboardUpdateLine(obj, 0, 'bye');
   assert.equal(obj.getScore(BorderScoreboard.scoreboardMakeLineId('hello', 0)), undefined);
   assert.equal(obj.getScore(BorderScoreboard.scoreboardMakeLineId('bye', 0)), 10);

   resetCtx({ uhcTick: 40, nextShrinkIndex: 1, nextShrinkTick: 100, targetRadius: null, shrinkDuration: 0, shrinkStartTick: 0 });
   assert.equal(BorderScoreboard.scoreboardComputeNextLabel(), '60s');
   assert.equal(BorderScoreboard.scoreboardComputeNextBorder(), CHECKPOINTS[1]);

   ctx.uhcTick = 100;
   assert.equal(BorderScoreboard.scoreboardComputeNextLabel(), MinecraftColor.darkBlue + 'NOW');

   ctx.targetRadius = 80;
   ctx.shrinkStartTick = 90;
   ctx.shrinkDuration = 20;
   ctx.uhcTick = 100;
   assert.equal(BorderScoreboard.scoreboardComputeNextLabel(), '10s');
   assert.equal(BorderScoreboard.scoreboardComputeNextBorder(), 80);

   const players = [makePlayer({ id: 'sb-1' })];
   renderCache.aliveTeamDirty = true;
   const bar = BorderScoreboard.scoreboardGetAliveTeamBar(players);
   assert.ok(bar.includes('▒'), 'an alive team is painted on the bar');
   assert.equal(BorderScoreboard.scoreboardGetAliveTeamBar(players), bar, 'the bar is cached');

   renderCache.aliveTeamDirty = true;
   assert.equal(BorderScoreboard.scoreboardGetAliveTeamBar([]), MinecraftColor.gray + '-');

   BorderScoreboard.scoreboardClear();
   assert.equal(ctx.objective, null);
   assert.equal(BorderScoreboard.scoreCache.size, 0);
});

test('border manager resets its context and runs the end sequence once', (t) => {
   t.after(() => {
      setUhcPlayers([]);
      resetCtx({ isRunning: false, wbBounds: null });
   });

   ctx.borderRadius = 0;
   ctx.wbBounds = null;
   ctx.nextShrinkIndex = 10;
   BorderManager.resetBorderState();
   assert.equal(ctx.borderRadius, CHECKPOINTS[0]);
   assert.equal(ctx.borderReady, true);
   assert.equal(ctx.nextShrinkIndex, 1);
   assert.equal(ctx.endSeqState, 0);
   assert.equal(ctx.endSeqStartTick, -1);
   assert.deepEqual(ctx.wbBounds, [500, -500, -500, 500]);

   BorderManager.resetUiState();
   assert.equal(renderCache.aliveTeamDirty, true);
   assert.equal(renderCache.lastBorderRadius, -1);

   const target = {};
   BorderManager.resetContext(target);
   assert.equal(target.isRunning, false);
   assert.equal(target.borderRadius, CHECKPOINTS[0]);
   assert.equal(renderCache.lastPlayerCount, -1);

   resetCtx({ nextShrinkIndex: CHECKPOINTS.length, targetRadius: null, endSeqStartTick: -1, endSeqState: 0, uhcTick: 50 });
   BorderManager.endSequenceTick();
   assert.equal(ctx.endSeqStartTick, 50, 'the end sequence waits one tick first');

   ctx.uhcTick = 500;
   BorderManager.endSequenceTick();
   assert.notEqual(ctx.endSeqState, 0, 'the next step runs after the delay');
   assert.equal(ctx.endSeqStartTick, 500);

   ctx.endSeqState = END_SEQUENCE_STATE.COMPLETED;
   BorderManager.endSequenceTick();
   assert.equal(ctx.endSeqState, END_SEQUENCE_STATE.COMPLETED, 'a completed sequence stays done');
});
