import { logError } from './ErrorHandler.js';

// Show one form and hand back its response, or null when the player closed it.
// One owner for the cancel check and the error log, so every menu behaves the
// same when a form is dismissed or fails to show.
//
//   showForm(player, form, 'Menu', 'main menu failed').then((res) => {
//      if (!res) return;
//      ...
//   });
export function showForm(player, form, tag = 'UI', label = 'form failed') {
   if (!form || typeof form.show !== 'function') return Promise.resolve(null);
   return form
      .show(player)
      .then((res) => (res && !res.canceled ? res : null))
      .catch((error) => {
         logError(tag, label, error);
         return null;
      });
}
