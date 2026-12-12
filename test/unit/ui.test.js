import test from 'node:test';
import assert from 'node:assert/strict';

import { __test as uiTest } from './mock/minecraft-server-ui.js';
import { __test as serverTest } from './mock/minecraft-server.js';
import { flushMicrotasks, makePlayer } from './support.js';

import { AdminMenu } from '../../behavior_packs/uhcrun-b/scripts/ui/menu/MenuAdmin.js';
import { Managements, playerLists } from '../../behavior_packs/uhcrun-b/scripts/ui/menu/MenuAdminForms.js';
import { Credits, Features, Ranks } from '../../behavior_packs/uhcrun-b/scripts/ui/menu/MenuInfo.js';
import { openMainMenu } from '../../behavior_packs/uhcrun-b/scripts/ui/menu/MenuMain.js';
import { showTeleportForm } from '../../behavior_packs/uhcrun-b/scripts/ui/menu/MenuTeleport.js';
import { openRankMenu } from '../../behavior_packs/uhcrun-b/scripts/ui/rank/RankUI.js';
import { openReviveFlow } from '../../behavior_packs/uhcrun-b/scripts/ui/revive/ReviveUI.js';
import { openTeamMenu } from '../../behavior_packs/uhcrun-b/scripts/ui/team/TeamActionsUI.js';
import { allPlayersCache, inventoryCache, playerCache, playerTeamCache, uhcPlayerIds, uhcPlayersCache } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';
import { setGameRunningState } from '../../behavior_packs/uhcrun-b/scripts/features/match/State_Game.js';
import { deathLocation, teamPlayerIndex } from '../../behavior_packs/uhcrun-b/scripts/features/team/State_Team.js';

function resetUi() {
   uiTest.reset();
   inventoryCache.clear();
   playerCache.clear();
   playerTeamCache.clear();
   uhcPlayerIds.clear();
   uhcPlayersCache.length = 0;
   allPlayersCache.length = 0;
   serverTest.worldPlayers.length = 0;
   deathLocation.clear();
   teamPlayerIndex.forEach((members) => members.clear());
   setGameRunningState(false);
}

test('main menu shows the player buttons and teleports on Spawn', async (t) => {
   resetUi();
   t.after(resetUi);

   let teleports = 0;
   const player = makePlayer({ id: 'main-1', teleport: () => teleports++ });

   openMainMenu(player);
   assert.equal(uiTest.shown[0].buttons.length, 5);
   assert.equal(uiTest.shown[0].titleText, '§g§r');

   uiTest.queueResponse({ selection: 0, canceled: false });
   openMainMenu(player);
   await flushMicrotasks();
   assert.equal(teleports, 1);
});

test('main menu adds the Admin button only for admins', (t) => {
   resetUi();
   t.after(resetUi);

   const admin = makePlayer({ id: 'main-2', hasTag: (tag) => tag === 'admin' });
   openMainMenu(admin);
   assert.equal(uiTest.shown[0].buttons.length, 6);
   assert.equal(uiTest.shown[0].buttons[5].text, 'Admin');
});

test('info menus show the current version and open the rank menu', (t) => {
   resetUi();
   t.after(resetUi);
   const player = makePlayer({ id: 'info-1' });

   Credits(player);
   const credits = uiTest.shown[0];
   assert.ok(credits.fields.some((field) => field.text === '§726BETA07'));
   assert.equal(credits.buttons.length, 1);

   Features(player);
   assert.ok(uiTest.shown[1].fields.length > 10);

   Ranks(player);
   assert.equal(uiTest.shown[2].buttons.length, 5, 'the rank menu is registered');
});

test('admin menu dumps map data with real newlines', async (t) => {
   resetUi();
   t.after(resetUi);
   const player = makePlayer({ id: 'admin-1', hasTag: (tag) => tag === 'admin' });

   AdminMenu(player);
   assert.equal(uiTest.shown[0].buttons.length, 12);

   uiTest.queueResponse({ selection: 6, canceled: false });
   AdminMenu(player);
   await flushMicrotasks();

   const dump = uiTest.shown.find((form) => form.titleText === 'Map Data Dump');
   assert.ok(dump, 'the dump form opened');
   assert.ok(dump.bodyText.includes('\n'), 'body has real line breaks');
   assert.equal(dump.bodyText.includes('\\n'), false, 'no literal backslash-n');
   assert.ok(dump.bodyText.includes('teamPlayerIndex'));
});

test('admin forms list players and open the team editor', async (t) => {
   resetUi();
   t.after(resetUi);

   const admin = makePlayer({ id: 'admin-2', hasTag: (tag) => tag === 'admin' });
   const target = makePlayer({ id: 'target-1' });
   playerCache.set('target-1', target);
   uhcPlayersCache.push(target);
   allPlayersCache.push(target);

   playerLists(admin);
   assert.equal(uiTest.shown[0].buttons.length, 3, 'one player + console + back');

   uiTest.queueResponse({ selection: 0, canceled: false });
   Managements(admin);
   assert.equal(uiTest.shown[1].buttons.length, 2, 'one player + back');

   uiTest.queueResponse({ selection: 0, canceled: false });
   Managements(admin);
   await flushMicrotasks();

   const editor = uiTest.shown.find((form) => form.titleText.includes('Manage Team'));
   assert.ok(editor, 'the editor opens for the player');
   assert.equal(editor.buttons.length, 11, 'remove + 9 teams + back');
});

test('teleport menu offers random, all players and back for an admin', async (t) => {
   resetUi();
   t.after(resetUi);

   let teleports = 0;
   const admin = makePlayer({ id: 'tp-admin', hasTag: (tag) => tag === 'admin', teleport: () => teleports++ });
   const other = makePlayer({ id: 'tp-other', hasTag: (tag) => tag === 'uhc' });
   serverTest.worldPlayers.push(other);

   showTeleportForm(admin, true);
   const form = uiTest.shown[0];
   assert.equal(form.buttons[0].text, 'Random Teleport');
   assert.equal(form.buttons[1].text, 'All Players');
   assert.equal(form.buttons[form.buttons.length - 1].text, 'Back');

   uiTest.queueResponse({ selection: 0, canceled: false });
   showTeleportForm(admin, true);
   await flushMicrotasks();
   assert.equal(teleports, 1);
});

test('rank menu opens the survival board', async (t) => {
   resetUi();
   t.after(resetUi);
   const player = makePlayer({ id: 'rank-1' });

   openRankMenu(player);
   assert.equal(uiTest.shown[0].buttons.length, 5);

   uiTest.queueResponse({ selection: 2, canceled: false });
   openRankMenu(player);
   await flushMicrotasks();

   const survival = uiTest.shown.find((form) => form.titleText.includes('Player Survival'));
   assert.ok(survival, 'the survival board opened');
   assert.ok(survival.bodyText.includes('Survivors') || survival.bodyText.includes('No survival'));
});

test('revive flow opens the dead teammate list', (t) => {
   resetUi();
   t.after(resetUi);
   setGameRunningState(true);

   const reviver = makePlayer({ id: 'rev-1' });
   const target = makePlayer({ id: 'dead-1' });
   const head = { typeId: 'minecraft:player_head', amount: 1 };
   const container = {
      size: 36,
      getItem: () => head,
      setItem: () => {},
   };

   reviver.getComponent = (id) => (id === 'minecraft:inventory' ? { container } : undefined);
   playerCache.set('rev-1', reviver);
   playerCache.set('dead-1', target);
   uhcPlayerIds.add('rev-1');
   playerTeamCache.set('rev-1', 'team1');
   playerTeamCache.set('dead-1', 'team1');
   deathLocation.set('dead-1', { x: 0, y: 64, z: 0 });

   openReviveFlow(reviver);

   assert.equal(uiTest.shown.length, 1);
   assert.equal(uiTest.shown[0].buttons.length, 2, 'one dead teammate + back');
});

test('team menu joins the selected team', async (t) => {
   resetUi();
   t.after(resetUi);

   const player = makePlayer({ id: 'team-1' });
   playerCache.set('team-1', player);

   openTeamMenu(player);
   assert.equal(uiTest.shown[0].buttons.length, 12, '9 teams + leave + refresh + back');

   uiTest.queueResponse({ selection: 0, canceled: false });
   openTeamMenu(player);
   await flushMicrotasks();

   assert.equal(playerTeamCache.get('team-1'), 'team1');
   assert.equal(teamPlayerIndex.get('team1').has('team-1'), true);
});
