import test from 'node:test';
import assert from 'node:assert/strict';

import { __test } from './mock/minecraft-server.js';
import { makePlayer } from './support.js';

import BlockFiller from '../../behavior_packs/uhcrun-b/scripts/features/block-filler/BlockFiller.js';
import EndSequence from '../../behavior_packs/uhcrun-b/scripts/features/block-filler/BlockFillerEndSequence.js';
import FillQueue from '../../behavior_packs/uhcrun-b/scripts/features/block-filler/BlockFillerFillQueue.js';
import PatternEnqueue from '../../behavior_packs/uhcrun-b/scripts/features/block-filler/BlockFillerPatternEnqueue.js';
import TaskBuilder from '../../behavior_packs/uhcrun-b/scripts/features/block-filler/BlockFillerTaskBuilder.js';
import Util from '../../behavior_packs/uhcrun-b/scripts/features/block-filler/BlockFillerUtil.js';
import { END_SEQUENCE_STATE, MODE } from '../../behavior_packs/uhcrun-b/scripts/features/block-filler/BlockFillerConstants.js';

function resetFiller() {
   BlockFiller.fillReset();
}

test('util clamps bounds to the world height and counts blocks', () => {
   const bounds = Util.calculateBounds(10, -999, 10, -10, 999, -10);
   assert.deepEqual(bounds, { minX: -10, maxX: 10, minY: -64, maxY: 319, minZ: -10, maxZ: 10 });
   assert.equal(Util.calculateBlockCount({ minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1 }), 8);
   assert.equal(Util.calculateBounds(0, 0, 0, 40000000, 1, 1), null, 'out of range is rejected');
});

test('util splits the widest axis first', () => {
   const stack = [];
   Util.splitBounds({ minX: 0, maxX: 9, minY: 0, maxY: 3, minZ: 0, maxZ: 3 }, stack, Util.UPWARD_Y);
   assert.equal(stack.length, 2);
   assert.deepEqual([stack[0].minX, stack[0].maxX], [0, 4]);
   assert.deepEqual([stack[1].minX, stack[1].maxX], [5, 9]);
});

test('util randomBlock never repeats the same index twice', () => {
   Util.initPermutations();
   let previous = null;
   let repeats = 0;
   for (let i = 0; i < 30; i++) {
      const perm = Util.randomBlock(MODE.NETHER);
      assert.ok(perm, 'a nether permutation is returned');
      const id = perm.typeId ?? perm.type?.id;
      if (id === previous) repeats++;
      previous = id;
   }
   assert.equal(repeats, 0);
});

test('task builder uses fillBlocks for a static clear task', (t) => {
   t.after(resetFiller);
   const calls = [];
   const dimension = { fillBlocks: (volume, perm) => calls.push({ volume, perm }) };

   const task = TaskBuilder.createBoundsTask(dimension, { minX: 0, maxX: 3, minY: 60, maxY: 61, minZ: 0, maxZ: 3 }, MODE.CLEAR);
   const result = task(500);

   assert.equal(calls.length, 1, 'one volume fill');
   assert.deepEqual(result, { consumed: 32, done: true });
   assert.deepEqual(task(500), { consumed: 0, done: false, blocked: true, remaining: 0 }, 'a finished task is not re-run');
});

test('task builder splits a huge area into safe segments', (t) => {
   t.after(resetFiller);
   const dimension = { getBlock: () => ({ isValid: true, typeId: 'minecraft:stone', setPermutation: () => {} }) };

   const segments = TaskBuilder.createFillTask(dimension, 0, 0, 0, 120, 120, 120, MODE.CLEAR);

   assert.ok(segments.length > 1);
   assert.equal(
      segments.every((segment) => segment.blockCount <= Util.MAX_BLOCKS_PER_TASK),
      true,
   );
});

test('pattern segments rotate by 90 degrees', () => {
   const rotated = TaskBuilder.rotatePatternSegment({ name: 'top', x1: -16, z1: 9, x2: 16, z2: 16 });
   assert.deepEqual(rotated, { name: 'top', x1: 9, z1: -16, x2: 16, z2: 16 });

   const cache = TaskBuilder.buildPatternRotationCache([{ name: 'top', x1: -1, z1: 0, x2: 1, z2: 1 }]);
   assert.equal(cache.length, 4);
   assert.notDeepEqual(cache[0], cache[1]);
});

test('fill queue tracks pending blocks and clears them on reset', (t) => {
   t.after(resetFiller);
   resetFiller();

   assert.equal(FillQueue.queueTask(() => ({ consumed: 5, done: true }), 5), true);
   assert.equal(FillQueue.pendingBlocks, 5);
   assert.equal(FillQueue.fillHasPendingWork(), true);

   assert.equal(FillQueue.processFillQueue(), 5);
   assert.equal(FillQueue.pendingBlocks, 0);
   assert.equal(FillQueue.TASK_QUEUE.length, 0);

   FillQueue.queueTask(() => ({ consumed: 1, done: false }), 200);
   FillQueue.resetQueue();
   assert.equal(FillQueue.pendingBlocks, 0);
   assert.equal(FillQueue.TASK_QUEUE.length, 0);
});

test('fill queue refuses work above the pending cap', (t) => {
   t.after(resetFiller);
   resetFiller();

   assert.equal(FillQueue.canQueueTask(Util.MAX_BLOCKS_PER_TASK + 1), false);
   assert.equal(FillQueue.queueTask(() => ({ consumed: 0, done: true }), 0), false);
   assert.equal(FillQueue.queueTask(() => ({ consumed: 0, done: true }), NaN), false);
});

test('fill queue stops at the per-tick block budget', (t) => {
   t.after(resetFiller);
   resetFiller();

   // A task that always has more work must not run until the queue is empty:
   // one tick writes at most MAX_BLOCKS_PER_TICK blocks.
   let calls = 0;
   FillQueue.queueTask((limit) => {
      calls++;
      return { consumed: limit, done: false };
   }, 5000);

   assert.equal(FillQueue.processFillQueue(), FillQueue.MAX_BLOCKS_PER_TICK);
   assert.equal(calls, 3, 'three 500-block calls fill the 1500 budget');
   assert.equal(FillQueue.pendingBlocks, 5000 - FillQueue.MAX_BLOCKS_PER_TICK);
   assert.equal(FillQueue.fillHasPendingWork(), true, 'work remains, so the loop keeps running');
});

test('fill queue stops on time even when every task is blocked', (t) => {
   t.after(() => {
      FillQueue.MAX_MS_PER_TICK = 8;
      resetFiller();
   });
   resetFiller();

   // A blocked task writes nothing, so only the clock can stop the loop. The
   // time check used to sit at the end of the loop, where a blocked task's
   // `continue` skipped it and the whole queue ran in one tick.
   let calls = 0;
   const blockedTask = () => {
      calls++;
      return { consumed: 0, blocked: true, remaining: 10 };
   };
   FillQueue.queueTask(blockedTask, 10);
   FillQueue.queueTask(blockedTask, 10);

   FillQueue.MAX_MS_PER_TICK = 0;
   assert.equal(FillQueue.processFillQueue(), 0);
   assert.equal(calls, 0, 'a zero time budget stops before the first task');
   assert.equal(FillQueue.TASK_QUEUE.length, 2, 'both tasks wait for the next tick');
});

test('fill queue retries a blocked task after the delay', (t) => {
   t.after(resetFiller);
   resetFiller();

   FillQueue.pushRetry(() => ({ consumed: 10, done: true }), 10);
   assert.equal(FillQueue.RETRY_QUEUE.length, 1);

   __test.advanceTicks(Util.RETRY_BASE_DELAY_TICKS);
   FillQueue.processRetryQueue();

   assert.equal(FillQueue.RETRY_QUEUE.length, 0);
   assert.equal(FillQueue.TASK_QUEUE.length, 1);
});

test('layered pattern tasks feed one layer per interval', (t) => {
   t.after(resetFiller);
   resetFiller();

   const pattern = TaskBuilder.createPatternTask('test_pattern', MODE.CLEAR, [TaskBuilder.createPatternSegment('ring', -2, -2, 2, 2)], {
      delay: 1,
      startTopY: 63,
      fillBottomY: 62,
   });
   const player = makePlayer({ id: 'layer-1', location: { x: 0, y: 65, z: 0 } });
   player.dimension = { getBlock: () => ({ isValid: true, typeId: 'minecraft:stone', setPermutation: () => {} }) };

   PatternEnqueue.registerLayeredTask(player, pattern);
   assert.equal(PatternEnqueue.ACTIVE_LAYERED_TASKS.length, 1);

   PatternEnqueue.processLayeredTasks();
   assert.ok(FillQueue.pendingBlocks > 0, 'layer 0 was queued');

   PatternEnqueue.resetActiveTasks();
});

test('end sequence timers, labels and steps match the state machine', () => {
   assert.equal(EndSequence.shouldAdvanceEndSequence(0, END_SEQUENCE_STATE.INITIAL_WAIT, -1, false), false);
   assert.equal(EndSequence.shouldAdvanceEndSequence(100, END_SEQUENCE_STATE.INITIAL_WAIT, 0, false), true);
   assert.equal(EndSequence.shouldAdvanceEndSequence(50, END_SEQUENCE_STATE.PATTERN1, 0, true), false);
   assert.equal(EndSequence.shouldAdvanceEndSequence(50, END_SEQUENCE_STATE.PATTERN1, 0, false), true);

   assert.equal(EndSequence.getEndSequenceLabel(0, END_SEQUENCE_STATE.PATTERN3, 0, true), 'Filling Nether Wall');
   assert.equal(EndSequence.getEndSequenceLabel(0, END_SEQUENCE_STATE.PATTERN3, 0, false), 'Nether Wall Done');
   assert.equal(EndSequence.getEndSequenceLabel(0, END_SEQUENCE_STATE.COMPLETED, 0, false), 'Game Over');

   const step = EndSequence.getEndSequenceStep(END_SEQUENCE_STATE.PATTERN3);
   assert.equal(typeof step.run, 'function');
   assert.equal(EndSequence.getEndSequenceStep(99), null);
});

test('block filler exposes the fill queue controls', (t) => {
   t.after(resetFiller);
   resetFiller();

   assert.equal(BlockFiller.fillIsIdle(), true);
   BlockFiller.fillAddTask(() => ({ consumed: 4, done: true }), 4);
   assert.equal(BlockFiller.fillIsIdle(), false);
   assert.equal(BlockFiller.fillHasPendingWork(), true);

   BlockFiller.fillReset();
   assert.equal(BlockFiller.fillIsIdle(), true);
   assert.equal(BlockFiller.fillHasPendingWork(), false);
});
