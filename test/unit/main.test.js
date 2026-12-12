import test from 'node:test';
import assert from 'node:assert/strict';

import { __test } from './mock/minecraft-server.js';
import { captureConsole, flushMicrotasks } from './support.js';

test('main.js loads every event and UI entry without errors', async (t) => {
   const { errors } = captureConsole(t);

   await import('../../behavior_packs/uhcrun-b/scripts/main.js');

   assert.deepEqual(errors, [], 'load error: ' + errors.join(' | '));
   assert.equal(__test.listeners('afterEvents', 'playerSpawn'), 1, 'playerSpawn is wired once');
   assert.equal(__test.listeners('beforeEvents', 'playerPlaceBlock'), 1, 'playerPlaceBlock is wired once');
});

test('the UI entries open their menu through the router', async (t) => {
   const { errors } = captureConsole(t);
   await import('../../behavior_packs/uhcrun-b/scripts/main.js');

   const { go } = await import('../../behavior_packs/uhcrun-b/scripts/shared/MenuRouter.js');
   const { ActionFormData, __test: ui } = await import('./mock/minecraft-server-ui.js');

   const player = {
      id: 'menu-player',
      name: 'Menu',
      isValid: true,
      hasTag: () => false,
      getDynamicProperty: () => undefined,
      location: { x: 0, y: 64, z: 0 },
      dimension: { id: 'overworld' },
   };

   ui.reset();
   go(player, 'main');
   await flushMicrotasks();

   assert.ok(ui.shown.length >= 1, 'the main menu was shown');
   assert.ok(ui.shown[0] instanceof ActionFormData);
   assert.deepEqual(errors, []);
});
