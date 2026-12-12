import { system } from '@minecraft/server';
import { OpQueue } from '../../shared/OpQueue.js';
import { logError, logWarn, nowMs } from '../../shared/Util.js';
import BlockFillerUtil from './BlockFillerUtil.js';

class BlockFillerFillQueue {
   TASK_QUEUE = new OpQueue();
   RETRY_QUEUE = new OpQueue();
   fillIntervalId = null;
   pendingBlocks = 0;

   MAX_ATTEMPTS = 20;
   // One budget for the whole tick. `system.currentTick` cannot change inside
   // this callback, so a tick comparison can never stop the loop: it used to
   // run 48 task calls of 500 blocks, up to 24,000 block writes in one tick.
   MAX_BLOCKS_PER_TICK = 1500;
   // The block count alone does not bound the time: a block that cannot use the
   // fillBlocks fast path costs a getBlock + setPermutation (2 native calls), so
   // 1500 blocks can be 3000 calls. Stop on time too and keep 1500 as the cap.
   MAX_MS_PER_TICK = 8;
   mainTickHandler = null;
   isEndgameHandler = () => false;

   setMainTickHandler(handler) {
      this.mainTickHandler = typeof handler === 'function' ? handler : null;
   }

   setIsEndgameHandler(handler) {
      this.isEndgameHandler = typeof handler === 'function' ? handler : () => false;
   }

   processFillQueue() {
      const isEndgame = this.isEndgameHandler();
      if (!isEndgame && system.currentTick % 2 !== 0) return 0;

      const PER_TASK_LIMIT = 500;
      let budgetLeft = this.MAX_BLOCKS_PER_TICK;
      let processed = 0;
      const startedAt = nowMs();

      // The time check is part of the loop condition, not a line at the end: a
      // task that returns blocked/done, or throws, jumps to `continue` and would
      // skip an end-of-loop check, so the whole queue (up to
      // TASK_QUEUE_HARD_CAP tasks) could run in one tick.
      while (this.TASK_QUEUE.length > 0 && budgetLeft > 0 && nowMs() - startedAt < this.MAX_MS_PER_TICK) {
         const task = this.TASK_QUEUE.peek();

         let result;
         try {
            result = task(Math.min(PER_TASK_LIMIT, budgetLeft));
         } catch (error) {
            logError('FillQueue', 'Task execution failed', error);
            this.TASK_QUEUE.shift();
            continue;
         }

         const consumed = result.consumed | 0;

         if (consumed > 0) {
            processed += consumed;
            budgetLeft -= consumed;
            this.pendingBlocks -= consumed;
            if (this.pendingBlocks < 0) this.pendingBlocks = 0;
         }

         // A blocked task stops at an unloaded chunk, but the blocks it already
         // wrote count against the tick budget too.
         if (result.blocked) {
            this.pushRetry(task, this.normalizeRemaining(result.remaining));
            this.TASK_QUEUE.shift();
            continue;
         }

         if (result.done) {
            this.TASK_QUEUE.shift();
            continue;
         }

         if (consumed <= 0) {
            // No progress and no block in the way: drop the task instead of
            // spinning on the same head forever.
            logWarn('FillQueue', 'Task made no progress, dropped');
            this.TASK_QUEUE.shift();
         }
      }

      return processed;
   }

   canQueueTask(blockCount) {
      if (blockCount > BlockFillerUtil.MAX_BLOCKS_PER_TASK) return false;
      if (this.TASK_QUEUE.length >= BlockFillerUtil.TASK_QUEUE_HARD_CAP) return false;
      if (this.pendingBlocks + blockCount >= BlockFillerUtil.MAX_PENDING_BLOCKS) return false;
      return true;
   }

   queueTask(task, blockCount) {
      if (blockCount <= 0 || !Number.isFinite(blockCount)) return false;

      if (!this.canQueueTask(blockCount)) return false;

      this.TASK_QUEUE.push(task);

      this.pendingBlocks += blockCount;
      if (this.pendingBlocks > BlockFillerUtil.MAX_PENDING_BLOCKS) {
         this.pendingBlocks = BlockFillerUtil.MAX_PENDING_BLOCKS;
      }

      this.startFillLoopIfNeeded();
      return true;
   }

   fillAddTask(task, blockCount) {
      if (blockCount <= 0 || !Number.isFinite(blockCount)) return;

      if (!this.queueTask(task, blockCount)) {
         this.pushRetry(task, blockCount);
      }
   }

   normalizeRemaining(value) {
      if (!Number.isFinite(value)) return 0;
      if (value <= 0) return 0;
      return value | 0;
   }

   pushRetry(task, blockCount) {
      if (blockCount <= 0 || !Number.isFinite(blockCount)) return;

      const headroom = BlockFillerUtil.MAX_PENDING_BLOCKS - this.pendingBlocks;
      const clampedCount = Math.min(blockCount, Math.max(0, headroom));

      // pendingBlocks counts TASK_QUEUE only: a retry entry is added back when
      // the task is queued again. Subtracting an evicted entry here and a
      // dropped entry below pushed the counter negative, so
      // fillHasPendingWork() reported "done" while work was still waiting.
      if (this.RETRY_QUEUE.length >= BlockFillerUtil.RETRY_QUEUE_LIMIT) {
         this.RETRY_QUEUE.shift();
      }

      if (clampedCount <= 0) return;

      this.RETRY_QUEUE.push({
         task,
         blockCount: clampedCount,
         nextTryTick: system.currentTick + BlockFillerUtil.RETRY_BASE_DELAY_TICKS,
         attempts: 0,
      });
   }

   processRetryQueue() {
      if (this.RETRY_QUEUE.length === 0) return;

      let i = 0;
      let processed = 0;
      const now = system.currentTick;

      while (i < this.RETRY_QUEUE.length && processed < 35) {
         const entry = this.RETRY_QUEUE.at(i);

         if (entry.nextTryTick > now) {
            i++;
            continue;
         }

         if (entry.attempts >= this.MAX_ATTEMPTS) {
            this.RETRY_QUEUE.removeAt(i);
            continue;
         }

         if (this.canQueueTask(entry.blockCount) && this.queueTask(entry.task, entry.blockCount)) {
            this.RETRY_QUEUE.removeAt(i);
            processed++;
            continue;
         }

         entry.attempts = (entry.attempts + 1) | 0;
         entry.nextTryTick = now + Math.min(BlockFillerUtil.RETRY_BASE_DELAY_TICKS * entry.attempts, 60);

         i++;
      }
   }

   // เรียกใช้งาน runTimeout แทน interval เพื่อประหยัดพลังงานการประมวลผลของ CPU
   startFillLoopIfNeeded() {
      if (this.fillIntervalId !== null) return;

      const tick = () => {
         if (!this.fillIntervalId) return;
         this.fillIntervalId = null;
         this.mainTickHandler?.();
      };

      this.fillIntervalId = system.runTimeout(tick, BlockFillerUtil.FILL_INTERVAL_TICKS);
   }

   _rescheduleIfNeeded() {
      if (this.TASK_QUEUE.length === 0 && this.RETRY_QUEUE.length === 0) return;
      this.startFillLoopIfNeeded();
   }

   fillIsIdle() {
      return this.fillIntervalId === null;
   }

   // The loop stops itself (BlockFiller.mainTick) only when the task queue, the
   // retry queue and the layered tasks are all empty, so a scheduled tick is
   // the reliable "work remains" signal.
   fillHasPendingWork() {
      return !this.fillIsIdle();
   }

   stopFillLoop() {
      if (this.fillIntervalId !== null) {
         system.clearRun(this.fillIntervalId);
         this.fillIntervalId = null;
      }
   }

   resetQueue() {
      this.stopFillLoop();

      this.TASK_QUEUE.clear();
      this.RETRY_QUEUE.clear();
      this.pendingBlocks = 0;
   }
}

const _fillQueue = new BlockFillerFillQueue();
export default _fillQueue;
