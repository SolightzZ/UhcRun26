import test from 'node:test';
import assert from 'node:assert/strict';

import {
   applyKnockbackFromDelta,
   applyKnockbackXZ,
   createLoc,
   dynamicToast,
   fitsUtf8ByteLimit,
   freeLoc,
   getOverworld,
   isValidEntity,
   normalizeXZ,
   randomInt,
   runEventHandlers,
   setAdventure,
   setSpectator,
   setSurvival,
   utf8ByteLength,
   KB,
} from '../../behavior_packs/uhcrun-b/scripts/shared/Util.js';
import { __test } from './mock/minecraft-server.js';
import { captureConsole, flushMicrotasks, makePlayer } from './support.js';

test('utf8ByteLength counts ASCII, 2-byte, 3-byte and 4-byte characters', () => {
   assert.equal(utf8ByteLength(''), 0);
   assert.equal(utf8ByteLength('abc'), 3);
   assert.equal(utf8ByteLength('é'), 2);
   assert.equal(utf8ByteLength('ก'), 3);
   assert.equal(utf8ByteLength('😀'), 4);
   assert.equal(utf8ByteLength('aก😀'), 8);
});

test('fitsUtf8ByteLimit uses the cheap upper bound and the exact count', () => {
   assert.equal(fitsUtf8ByteLimit('abc', 3), true);
   assert.equal(fitsUtf8ByteLimit('abc', 2), false);
   assert.equal(fitsUtf8ByteLimit('กก', 6), true);
   assert.equal(fitsUtf8ByteLimit('กก', 5), false);
   assert.equal(fitsUtf8ByteLimit(undefined, 1), true);
});

test('normalizeXZ returns a unit vector and the length', () => {
   assert.deepEqual(normalizeXZ(3, 4), { nx: 0.6, nz: 0.8, len: 5 });
   assert.deepEqual(normalizeXZ(0, 0), { nx: 0, nz: 0, len: 1 });
});

test('applyKnockbackXZ clamps the horizontal part', (t) => {
   captureConsole(t);
   const calls = [];
   const entity = { isValid: true, applyKnockback: (dir, vertical) => calls.push({ dir, vertical }) };

   applyKnockbackXZ(entity, 1, 0, 5, KB.vertical);
   assert.equal(calls.length, 1);
   assert.equal(calls[0].dir.x, KB.maxHorizontal);
   assert.equal(calls[0].dir.z, 0);
   assert.equal(calls[0].vertical, KB.vertical);
});

test('applyKnockbackXZ ignores invalid entities and entity errors', (t) => {
   const { errors } = captureConsole(t);
   let called = 0;

   assert.doesNotThrow(() => applyKnockbackXZ(null, 1, 0, 1, 1));
   assert.doesNotThrow(() => applyKnockbackXZ({ isValid: false, applyKnockback: () => called++ }, 1, 0, 1, 1));
   assert.equal(called, 0);

   const broken = {
      isValid: true,
      applyKnockback: () => {
         throw new Error('entity gone');
      },
   };
   assert.doesNotThrow(() => applyKnockbackXZ(broken, 1, 0, 1, 1));
   assert.equal(errors.length, 1);
});

test('applyKnockbackFromDelta pushes away from the attacker', (t) => {
   captureConsole(t);
   const calls = [];
   const entity = { isValid: true, applyKnockback: (dir) => calls.push(dir) };

   applyKnockbackFromDelta(entity, 0, 0, 10, 0, 1, 1);
   assert.equal(calls[0].x, 1);
   assert.equal(calls[0].z, 0);
});

test('randomInt stays inside the range and is an integer', () => {
   for (let i = 0; i < 200; i++) {
      const value = randomInt(3, 7);
      assert.ok(Number.isInteger(value));
      assert.ok(value >= 3 && value <= 7);
   }
});

test('isValidEntity is false for null and for throwing getters', () => {
   assert.equal(isValidEntity(null), false);
   assert.equal(isValidEntity(undefined), false);
   assert.equal(isValidEntity({ isValid: true }), true);
   assert.equal(
      isValidEntity({
         get isValid() {
            throw new Error('removed entity');
         },
      }),
      false,
   );
});

test('runEventHandlers keeps going after a handler throws', (t) => {
   const { errors } = captureConsole(t);
   const seen = [];

   runEventHandlers(
      [
         (event) => seen.push('a:' + event.value),
         () => {
            throw new Error('handler died');
         },
         (event) => seen.push('c:' + event.value),
      ],
      { value: 1 },
   );

   assert.deepEqual(seen, ['a:1', 'c:1']);
   assert.equal(errors.length, 1);
});

test('runEventHandlers logs an async rejection', async (t) => {
   const { errors } = captureConsole(t);

   runEventHandlers([() => Promise.reject(new Error('async handler'))], {});
   await flushMicrotasks();

   assert.equal(errors.length, 1);
});

test('dynamicToast keeps a fixed length and truncates long text', () => {
   const prefix = '§N§O§T§I§F§I§C§A§T§I§O§N';
   const short = dynamicToast('hi');
   // 'Z' appears only in the message part (default icon/bg do not use it).
   const long = dynamicToast('Z'.repeat(900));

   assert.ok(short.startsWith(prefix));
   assert.equal(short.length, long.length);
   assert.ok(short.includes('hi'));

   const keptChars = (long.match(/Z/g) ?? []).length;
   assert.equal(keptChars, 500);
});

test('createLoc and freeLoc reuse pooled objects', () => {
   const loc = createLoc(1, 2, 3);
   assert.deepEqual(loc, { x: 1, y: 2, z: 3 });

   freeLoc(loc);
   const again = createLoc(4, 5, 6);
   assert.equal(again, loc);
   assert.deepEqual(again, { x: 4, y: 5, z: 6 });
});

test('getOverworld throws a coded error when the dimension is missing', (t) => {
   t.after(() => __test.reset());
   __test.reset();
   __test.failDimensionLookup();

   assert.throws(
      () => getOverworld(),
      (error) => error.code === 'DIMENSION_NOT_READY',
   );
});

test('getOverworld returns the overworld once it is available', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const overworld = getOverworld();
   assert.equal(overworld.id, 'overworld');
   assert.equal(getOverworld(), overworld);
});

test('game mode helpers set the mode and swallow errors', (t) => {
   const { errors } = captureConsole(t);

   const modes = [];
   const player = makePlayer({ setGameMode: (mode) => modes.push(mode) });
   setSurvival(player);
   setAdventure(player);
   setSpectator(player);
   assert.deepEqual(modes, ['survival', 'adventure', 'spectator']);

   const broken = makePlayer({
      setGameMode: () => {
         throw new Error('no permission');
      },
   });
   assert.doesNotThrow(() => setSurvival(broken));
   assert.equal(errors.length, 1);
});
