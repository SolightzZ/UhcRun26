import test, { after } from 'node:test';
import assert from 'node:assert/strict';

import { __test, world } from './mock/minecraft-server.js';
import { __test as uiTest } from './mock/minecraft-server-ui.js';
import { captureConsole, flushMicrotasks, makePlayer } from './support.js';

import { uhcCheck, uhcClear, uhcClearAll } from '../../behavior_packs/uhcrun-b/scripts/commands/cacheCommands.js';
import { confirmAction } from '../../behavior_packs/uhcrun-b/scripts/commands/confirmAction.js';
import { HandlerCustomCommands } from '../../behavior_packs/uhcrun-b/scripts/commands/CustomCommands.js';
import { uhcDb } from '../../behavior_packs/uhcrun-b/scripts/commands/dbCommands.js';
import { beginLifecycle, endLifecycle } from '../../behavior_packs/uhcrun-b/scripts/commands/lifecycle.js';
import { cmd, setupOrReset } from '../../behavior_packs/uhcrun-b/scripts/commands/playerUtil.js';
import { tpa } from '../../behavior_packs/uhcrun-b/scripts/commands/teleport.js';
import { uhcEnd, uhcReset, uhcSetup } from '../../behavior_packs/uhcrun-b/scripts/commands/uhcCommands.js';
import { inventoryCache } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';
import { setGameRunningState } from '../../behavior_packs/uhcrun-b/scripts/features/match/State_Game.js';

// commands/playerUtil.js caches the spawn dimension on first use, so every
// command in this file must go to one recording stub from the start. The stub
// goes back to the mock after the last test so nothing outside this file sees it.
const commands = [];
const stubDimension = {
   runCommand: (command) => {
      commands.push(command);
      return { successCount: 1, command };
   },
};
const originalGetDimension = world.getDimension;
world.getDimension = () => stubDimension;
after(() => {
   world.getDimension = originalGetDimension;
});

function answerWithoutConfirm() {
   uiTest.queueResponse({ selection: 1, canceled: false });
}

test('lifecycle lock allows one operation at a time', (t) => {
   const messages = [];
   const originalSendMessage = world.sendMessage;
   world.sendMessage = (text) => messages.push(text);
   t.after(() => {
      world.sendMessage = originalSendMessage;
      endLifecycle('setup');
   });

   assert.equal(beginLifecycle('setup'), true);
   assert.equal(beginLifecycle('start'), false, 'second operation is refused');

   endLifecycle('start');
   assert.equal(beginLifecycle('end'), false, 'a wrong name does not release the lock');

   __test.advanceTicks(1);
   assert.ok(messages.some((text) => text.includes('Busy')), 'the refused operation tells the players');

   endLifecycle('setup');
   assert.equal(beginLifecycle('end'), true);
   endLifecycle('end');
});

test('confirmAction runs the callback only on Confirm', async (t) => {
   t.after(() => uiTest.reset());

   uiTest.queueResponse({ selection: 1, canceled: false });
   let confirmed = 0;
   confirmAction(makePlayer(), 'Title', 'Body', () => confirmed++);
   await flushMicrotasks();
   assert.equal(confirmed, 1);

   uiTest.queueResponse({ selection: 0, canceled: false });
   confirmAction(makePlayer(), 'Title', 'Body', () => confirmed++);
   await flushMicrotasks();
   assert.equal(confirmed, 1, 'Cancel does not run the callback');

   uiTest.queueResponse({ canceled: true, cancelationReason: 'UserClosed' });
   confirmAction(makePlayer(), 'Title', 'Body', () => confirmed++);
   await flushMicrotasks();
   assert.equal(confirmed, 1);
});

test('cache commands send a result message after confirmation', async (t) => {
   t.after(() => uiTest.reset());

   const messages = [];
   const player = makePlayer({ sendMessage: (msg) => messages.push(msg) });

   answerWithoutConfirm();
   uhcClear(player);
   await flushMicrotasks();
   assert.ok(messages.some((m) => m.includes('Runtime caches cleared')));

   answerWithoutConfirm();
   uhcClearAll(player);
   await flushMicrotasks();
   assert.ok(messages.some((m) => m.includes('All caches and stats cleared')));

   answerWithoutConfirm();
   uhcCheck(player);
   await flushMicrotasks();
   __test.advanceTicks(1);
   assert.ok(messages.some((m) => m.includes('[UHC Cache]')));
});

test('uhcDb prints the read-only report', (t) => {
   const lines = [];
   const player = makePlayer({ sendMessage: (msg) => lines.push(msg) });

   uhcDb(player);

   assert.ok(lines.length >= 5);
   assert.ok(lines[0].includes('[DB] gauge'));
   assert.ok(lines.some((line) => line.includes('uhc_playerStats')));
});

test('tpa opens the teleport form for an admin and warns a uhc player', (t) => {
   t.after(() => {
      setGameRunningState(false);
      uiTest.reset();
   });
   setGameRunningState(true);

   const admin = makePlayer({ hasTag: (tag) => tag === 'admin' });
   tpa(admin);
   __test.advanceTicks(1);
   assert.equal(uiTest.shown.length, 1);

   const uhcPlayer = makePlayer({ id: 'u1', hasTag: (tag) => tag === 'uhc' });
   tpa(uhcPlayer);
   __test.advanceTicks(1);
   assert.equal(uiTest.shown.length, 1, 'uhc players do not get the form');
});

test('uhcSetup applies the pre-game rules and loads the structure', async (t) => {
   commands.length = 0;
   t.after(() => endLifecycle('setup'));

   answerWithoutConfirm();
   uhcSetup(makePlayer());
   await flushMicrotasks();

   assert.equal(world.gameRules.pvp, false);
   assert.equal(world.gameRules.fallDamage, false);
   assert.equal(world.gameRules.sendCommandFeedback, false);

   // The setup commands are spread over ticks on purpose, so the structure load
   // lands a few ticks after the confirm form closes.
   __test.advanceTicks(20);
   assert.ok(commands.includes('structure load uhc1 569 100 569'));
   assert.ok(commands.some((command) => command.startsWith('tickingarea add')));
});

test('uhcReset clears the match and restores the pre-game rules', async (t) => {
   commands.length = 0;
   t.after(() => endLifecycle('reset'));

   answerWithoutConfirm();
   uhcReset(makePlayer());
   await flushMicrotasks();

   assert.equal(world.gameRules.pvp, false);
   assert.ok(commands.includes('gamerule invisiblearmor false'));
   assert.ok(commands.includes('effect @a clear'));
});

test('uhcEnd disables pvp and sends every player back to spawn', async (t) => {
   commands.length = 0;
   t.after(() => endLifecycle('end'));

   answerWithoutConfirm();
   uhcEnd(makePlayer());
   await flushMicrotasks();

   assert.equal(world.gameRules.pvp, false);
   assert.equal(world.gameRules.showCoordinates, false);
   assert.ok(commands.includes('gamerule invisiblearmor false'));
});

test('playerUtil setupOrReset clears the inventory and adds the compass', (t) => {
   t.after(() => inventoryCache.clear());
   inventoryCache.clear();

   const calls = { cleared: 0, lastItem: null, teleports: 0, effects: 0 };
   const container = {
      size: 36,
      clearAll() {
         calls.cleared++;
      },
      setItem(_slot, item) {
         calls.lastItem = item;
      },
      getItem() {
         return undefined;
      },
   };
   const player = makePlayer({
      id: 'setup-1',
      getComponent: (id) => (id === 'minecraft:inventory' ? { container } : undefined),
      teleport: () => calls.teleports++,
      addEffect: () => calls.effects++,
   });

   setupOrReset(player);

   assert.equal(calls.cleared, 1);
   assert.equal(calls.lastItem.typeId, 'minecraft:compass');
   assert.equal(calls.teleports, 1);

   __test.advanceTicks(1);
   assert.equal(calls.effects, 3, 'three setup effects run on the next tick');
});

test('cmd swallows a broken dimension without throwing', (t) => {
   const { errors } = captureConsole(t);
   const originalRunCommand = stubDimension.runCommand;
   stubDimension.runCommand = () => {
      throw new Error('no dimension');
   };
   t.after(() => {
      stubDimension.runCommand = originalRunCommand;
   });

   assert.doesNotThrow(() => cmd('say hi'));
   assert.equal(errors.length >= 1, true);
});

test('CustomCommands registers the 10 commands and runs a handler', (t) => {
   t.after(() => uiTest.reset());
   const registered = [];
   const callbacks = [];

   HandlerCustomCommands({
      customCommandRegistry: {
         registerCommand(definition, callback) {
            registered.push(definition);
            callbacks.push(callback);
            return true;
         },
      },
   });

   assert.deepEqual(
      registered.map((definition) => definition.name),
      [
         'addon:uhcsetup',
         'addon:uhcreset',
         'addon:uhcstart',
         'addon:uhcend',
         'addon:tpa',
         'addon:gui',
         'addon:check',
         'addon:db',
         'addon:clear',
         'addon:clearall',
      ],
   );
   const tpaDefinition = registered.find((d) => d.name === 'addon:tpa');
   assert.equal(tpaDefinition.permissionLevel, 0, 'addon:tpa is open to any player');
   assert.ok(registered.every((d) => d.cheatsRequired === false));

   const messages = [];
   const player = makePlayer({ sendMessage: (msg) => messages.push(msg) });
   const index = registered.findIndex((d) => d.name === 'addon:db');
   const result = callbacks[index]({ sourceEntity: player });

   assert.equal(result.status, 0);
   __test.advanceTicks(1);
   assert.ok(messages.some((m) => m.includes('[DB]')));
});
