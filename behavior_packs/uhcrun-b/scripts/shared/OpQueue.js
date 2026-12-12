// Reusable FIFO queue component. Use it instead of a plain array when the
// queue can grow: `array.shift()` and `array.splice(0, n)` are O(n) per call,
// so a long queue becomes O(n^2). Here the head moves forward and the dead
// prefix is compacted only when it gets large, so one op is O(1) amortised.
//
// Order is first-in, first-out. `at`, `removeAt` and `pop` let callers keep
// the old index and swap-remove code without touching the internal head.
export class OpQueue {
   items = [];
   head = 0;

   get length() {
      return this.items.length - this.head;
   }

   get isEmpty() {
      return this.head >= this.items.length;
   }

   push(value) {
      this.items.push(value);
   }

   peek() {
      return this.head < this.items.length ? this.items[this.head] : undefined;
   }

   at(index) {
      const position = this.head + index;
      return position < this.items.length ? this.items[position] : undefined;
   }

   shift() {
      if (this.head >= this.items.length) return undefined;
      const value = this.items[this.head];
      this.items[this.head] = undefined;
      this.head++;
      this.#compact();
      return value;
   }

   take(count) {
      const end = Math.min(this.head + count, this.items.length);
      const batch = this.items.slice(this.head, end);
      for (let i = this.head; i < end; i++) this.items[i] = undefined;
      this.head = end;
      this.#compact();
      return batch;
   }

   // Remove and return every item, in order.
   drain() {
      if (this.isEmpty) return [];
      const batch = this.items.slice(this.head);
      this.items.length = 0;
      this.head = 0;
      return batch;
   }

   pop() {
      if (this.isEmpty) return undefined;
      const value = this.items.pop();
      this.#compact();
      return value;
   }

   // Remove the item at a logical index and move the last item into its place.
   removeAt(index) {
      const position = this.head + index;
      if (position >= this.items.length) return undefined;
      const value = this.items[position];
      const last = this.items.pop();
      if (position < this.items.length) this.items[position] = last;
      this.#compact();
      return value;
   }

   clear() {
      this.items.length = 0;
      this.head = 0;
   }

   toArray() {
      return this.items.slice(this.head);
   }

   [Symbol.iterator]() {
      return this.items.slice(this.head)[Symbol.iterator]();
   }

   #compact() {
      if (this.head >= this.items.length) {
         this.items.length = 0;
         this.head = 0;
         return;
      }
      if (this.head >= 1024 && this.head * 2 >= this.items.length) {
         this.items = this.items.slice(this.head);
         this.head = 0;
      }
   }
}
