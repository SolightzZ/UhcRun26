import { logError } from './Util.js';

// Named handler registry. UI modules register their entry points here when
// they load (`main.js` imports every UI entry), so features and commands can
// start a flow with `go(player, name)` without importing `ui/`.
const _nav = new Map();

export function setNav(name, fn) {
   if (typeof fn !== 'function') {
      logError('MenuRouter', `Cannot register "${name}": handler is not a function`, null);
      return;
   }
   _nav.set(name, fn);
}

export function go(player, name, ...args) {
   const fn = _nav.get(name);
   if (!fn) {
      logError('MenuRouter', `Menu "${name}" not registered`, null);
      return;
   }
   try {
      const result = fn(player, ...args);
      if (result && typeof result.then === 'function') {
         result.then(undefined, (error) => logError('MenuRouter', `Menu "${name}" async failed`, error));
      }
   } catch (error) {
      logError('MenuRouter', `Menu "${name}" failed`, error);
   }
}
