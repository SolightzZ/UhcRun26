// Round-robin picker over a fixed sound list. The index lives in the closure,
// so a plugin only keeps the returned object.
//
//   const cycle = createSoundCycle(['note.pling', 'note.bass']);
//   cycle.next(); // 'note.pling'
//   cycle.next(); // 'note.bass'
export function createSoundCycle(sounds) {
   const list = sounds ?? [];
   let index = 0;

   return {
      get size() {
         return list.length;
      },
      next() {
         if (list.length === 0) return undefined;
         const sound = list[index];
         index = (index + 1) % list.length;
         return sound;
      },
   };
}
