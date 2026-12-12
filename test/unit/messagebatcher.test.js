import test from 'node:test';
import assert from 'node:assert/strict';

import { world, __test } from './mock/minecraft-server.js';
import {
   enqueueBroadcast,
   enqueueDimensionSound,
   enqueuePlayerMessage,
   enqueuePlayerSetActionBar,
   enqueuePlayerSound,
   enqueuePlayerTitle,
} from '../../behavior_packs/uhcrun-b/scripts/shared/MessageBatcher.js';
import { captureConsole, makePlayer } from './support.js';

function spyWorldMessages(t) {
   const sent = [];
   const original = world.sendMessage;
   world.sendMessage = (message) => sent.push(message);
   t.after(() => {
      world.sendMessage = original;
   });
   return sent;
}

function makeDisplayPlayer(overrides = {}) {
   const display = { messages: [], titles: [], bars: [], sounds: [] };
   const player = makePlayer({
      sendMessage: (message) => display.messages.push(message),
      playSound: (sound, options) => display.sounds.push({ sound, options }),
      onScreenDisplay: {
         setTitle: (title, options) => display.titles.push({ title, options }),
         setActionBar: (text) => display.bars.push(text),
      },
      ...overrides,
   });
   return { player, display };
}

test('enqueueBroadcast drops empty values and duplicate text', (t) => {
   t.after(() => __test.reset());
   __test.reset();
   const sent = spyWorldMessages(t);

   enqueueBroadcast('');
   enqueueBroadcast(null);
   enqueueBroadcast(42);
   enqueueBroadcast('unit broadcast A');
   enqueueBroadcast('unit broadcast A');
   __test.advanceTicks(1);

   assert.deepEqual(sent, ['unit broadcast A']);
});

test('enqueueBroadcast sends at most 10 messages per tick', (t) => {
   t.after(() => __test.reset());
   __test.reset();
   const sent = spyWorldMessages(t);

   for (let i = 0; i < 12; i++) enqueueBroadcast('unit batch ' + i);
   __test.advanceTicks(1);
   assert.equal(sent.length, 10);

   __test.advanceTicks(1);
   assert.equal(sent.length, 12);
   assert.equal(sent[11], 'unit batch 11');
});

function makeDisplayPlayers(count) {
   const players = [];
   const displays = [];
   for (let i = 0; i < count; i++) {
      const { player, display } = makeDisplayPlayer({ id: 'p' + i, name: 'P' + i });
      players.push(player);
      displays.push(display);
   }
   return { players, displays };
}

test('enqueuePlayerMessage sends to a valid player only', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const { player, display } = makeDisplayPlayer();
   const invalid = makePlayer({ isValid: false, sendMessage: () => assert.fail('must not send') });

   enqueuePlayerMessage(player, 'unit hello');
   enqueuePlayerMessage(invalid, 'unit hello 2');
   __test.advanceTicks(1);

   assert.deepEqual(display.messages, ['unit hello']);
});

test('54 players: 20 messages in one tick are not lost and drain by budget', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const { players, displays } = makeDisplayPlayers(54);
   const texts = [];
   for (let i = 0; i < 20; i++) {
      const text = 'load message ' + i;
      texts.push(text);
      enqueuePlayerMessage(players, text);
   }

   // 432 player calls per tick = 8 messages x 54 players.
   __test.advanceTicks(1);
   for (let p = 0; p < displays.length; p++) {
      assert.deepEqual(displays[p].messages, texts.slice(0, 8), 'tick 1, player ' + p);
   }

   __test.advanceTicks(1);
   for (let p = 0; p < displays.length; p++) {
      assert.deepEqual(displays[p].messages, texts.slice(0, 16), 'tick 2, player ' + p);
   }

   __test.advanceTicks(1);
   for (let p = 0; p < displays.length; p++) {
      assert.deepEqual(displays[p].messages, texts, 'tick 3, player ' + p);
   }
   assert.equal(__test.pendingTimers, 0, 'queue is empty');
});

test('54 players: one tick sends at most 432 player calls', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const { players, displays } = makeDisplayPlayers(54);
   for (let i = 0; i < 20; i++) enqueuePlayerMessage(players, 'budget message ' + i);

   __test.advanceTicks(1);

   let calls = 0;
   for (let p = 0; p < displays.length; p++) calls += displays[p].messages.length;
   assert.equal(calls, 432, '8 messages reached all 54 players');

   // Drain the rest so the next test starts with empty queues.
   __test.advanceTicks(4);
   assert.equal(__test.pendingTimers, 0);
});

test('54 players: the same text to the same 54 players is sent once', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const { players, displays } = makeDisplayPlayers(54);
   enqueuePlayerMessage(players, 'one shot');
   enqueuePlayerMessage(players, 'one shot');
   __test.advanceTicks(1);

   for (let p = 0; p < displays.length; p++) {
      assert.deepEqual(displays[p].messages, ['one shot'], 'player ' + p);
   }
});

test('the same text for two different recipients is kept for both', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const a = makeDisplayPlayer({ id: 'a', name: 'A' });
   const b = makeDisplayPlayer({ id: 'b', name: 'B' });

   enqueuePlayerMessage(a.player, 'tie');
   enqueuePlayerMessage(b.player, 'tie');
   __test.advanceTicks(1);

   assert.deepEqual(a.display.messages, ['tie']);
   assert.deepEqual(b.display.messages, ['tie']);
});

test('54 players: action bars drain by budget and dedupe on the same targets', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const { players, displays } = makeDisplayPlayers(54);
   const texts = [];
   for (let i = 0; i < 20; i++) {
      const text = 'bar ' + i;
      texts.push(text);
      enqueuePlayerSetActionBar(players, text);
      enqueuePlayerSetActionBar(players, text);
   }

   __test.advanceTicks(1);
   for (let p = 0; p < displays.length; p++) {
      assert.deepEqual(displays[p].bars, texts.slice(0, 8), 'tick 1, player ' + p);
   }

   __test.advanceTicks(2);
   for (let p = 0; p < displays.length; p++) {
      assert.deepEqual(displays[p].bars, texts, 'all bars, player ' + p);
   }
});

test('enqueuePlayerMessage accepts a list and skips invalid players', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const a = makeDisplayPlayer();
   const b = makeDisplayPlayer();
   const gone = makePlayer({ id: 'gone', isValid: false });

   enqueuePlayerMessage([a.player, gone, b.player], 'unit list');
   __test.advanceTicks(1);

   assert.deepEqual(a.display.messages, ['unit list']);
   assert.deepEqual(b.display.messages, ['unit list']);
});

test('enqueuePlayerSound uses the default sound options', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const { player, display } = makeDisplayPlayer();
   enqueuePlayerSound(player, 'note.pling');
   __test.advanceTicks(1);

   assert.equal(display.sounds.length, 1);
   assert.equal(display.sounds[0].sound, 'note.pling');
   assert.deepEqual(display.sounds[0].options, { volume: 0.8, pitch: 1 });
});

test('enqueuePlayerSound drops the location field', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const { player, display } = makeDisplayPlayer();
   enqueuePlayerSound(player, 'random.explode', { volume: 0.5, location: { x: 1, y: 2, z: 3 } });
   __test.advanceTicks(1);

   assert.deepEqual(display.sounds[0].options, { volume: 0.5 });
});

test('enqueuePlayerTitle sets the title with the fixed timings', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const { player, display } = makeDisplayPlayer();
   enqueuePlayerTitle(player, 'VICTORY', 'RED wins');
   __test.advanceTicks(1);

   assert.equal(display.titles.length, 1);
   assert.equal(display.titles[0].title, 'VICTORY');
   assert.equal(display.titles[0].options.subtitle, 'RED wins');
   assert.equal(display.titles[0].options.stayDuration, 200);
});

test('enqueuePlayerSetActionBar sends the bar once per text', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const { player, display } = makeDisplayPlayer();
   enqueuePlayerSetActionBar(player, 'unit bar A');
   enqueuePlayerSetActionBar(player, 'unit bar A');
   __test.advanceTicks(1);

   assert.deepEqual(display.bars, ['unit bar A']);
});

test('a player that throws does not stop the other players', (t) => {
   t.after(() => __test.reset());
   __test.reset();
   const { errors } = captureConsole(t);

   const broken = makePlayer({
      id: 'broken',
      sendMessage: () => {
         throw new Error('player left');
      },
   });
   const ok = makeDisplayPlayer({ id: 'ok' });

   enqueuePlayerMessage([broken, ok.player], 'unit keep going');
   __test.advanceTicks(1);

   assert.deepEqual(ok.display.messages, ['unit keep going']);
   assert.equal(errors.length, 1);
});

test('enqueueDimensionSound plays in the given dimension', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const calls = [];
   const dimension = { playSound: (sound, location) => calls.push({ sound, location }) };

   enqueueDimensionSound(dimension, 'random.orb', { x: 1, y: 2, z: 3 });
   __test.advanceTicks(1);

   assert.equal(calls.length, 1);
   assert.equal(calls[0].sound, 'random.orb');
   assert.deepEqual(calls[0].location, { x: 1, y: 2, z: 3 });
});

test('enqueueDimensionSound ignores missing arguments', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   assert.doesNotThrow(() => enqueueDimensionSound(null, 'sound', { x: 0, y: 0, z: 0 }));
   assert.doesNotThrow(() => enqueueDimensionSound({ playSound() {} }, '', { x: 0, y: 0, z: 0 }));
   assert.equal(__test.pendingTimers, 0);
});
