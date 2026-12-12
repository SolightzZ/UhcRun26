import test from 'node:test';
import assert from 'node:assert/strict';

import { OpQueue } from '../../behavior_packs/uhcrun-b/scripts/shared/OpQueue.js';

test('OpQueue keeps FIFO order for push, shift and take', () => {
   const queue = new OpQueue();
   queue.push('a');
   queue.push('b');
   queue.push('c');

   assert.equal(queue.length, 3);
   assert.equal(queue.peek(), 'a');
   assert.equal(queue.shift(), 'a');
   assert.deepEqual(queue.take(2), ['b', 'c']);
   assert.equal(queue.length, 0);
   assert.equal(queue.isEmpty, true);
   assert.equal(queue.shift(), undefined);
});

test('OpQueue at, removeAt and pop work on logical indexes', () => {
   const queue = new OpQueue();
   for (const value of [1, 2, 3, 4]) queue.push(value);

   assert.equal(queue.at(1), 2);
   assert.equal(queue.at(99), undefined);

   assert.equal(queue.removeAt(1), 2);
   assert.equal(queue.length, 3);
   assert.equal(queue.at(1), 4, 'last item swaps into the removed slot');
   assert.equal(queue.removeAt(99), undefined);

   assert.equal(queue.pop(), 3);
   assert.equal(queue.length, 2);
});

test('OpQueue drain, clear and toArray return the live items in order', () => {
   const queue = new OpQueue();
   queue.push('x');
   queue.push('y');

   assert.deepEqual(queue.toArray(), ['x', 'y']);
   assert.deepEqual([...queue], ['x', 'y']);

   queue.shift();
   queue.push('z');
   assert.deepEqual(queue.drain(), ['y', 'z']);
   assert.equal(queue.length, 0);

   queue.push('q');
   queue.clear();
   assert.equal(queue.length, 0);
   assert.deepEqual(queue.toArray(), []);
});

test('OpQueue stays correct after a long run of shift and push', () => {
   const queue = new OpQueue();
   for (let i = 0; i < 3000; i++) {
      queue.push(i);
      if (i % 2 === 0) queue.shift();
   }

   assert.equal(queue.length, 1500);
   assert.equal(queue.peek(), 1500);
   assert.equal(queue.at(1499), 2999);
});
