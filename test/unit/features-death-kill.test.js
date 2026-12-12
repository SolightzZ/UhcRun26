import test from 'node:test';
import assert from 'node:assert/strict';

import { __test, world } from './mock/minecraft-server.js';
import { makePlayer } from './support.js';

import { refreshPlayerCaches } from '../../behavior_packs/uhcrun-b/scripts/features/cache/CacheManager.js';
import { playerCache } from '../../behavior_packs/uhcrun-b/scripts/features/cache/State_Cache.js';
import { getDeathDisplayInfo, resolveDeathCause, sendDeathMessage } from '../../behavior_packs/uhcrun-b/scripts/features/death/DeathUI.js';
import { getRecentHitEntry, handlerHit, hitRegistry, resolveKiller, trackHit } from '../../behavior_packs/uhcrun-b/scripts/features/kill/HitTracker.js';
import { handleFirstBlood, handleKillStreak, handleMultiKill, incrementPairHistory, killStreak, multiKill, resetAnnouncer } from '../../behavior_packs/uhcrun-b/scripts/features/kill/KillAnnouncer.js';
import { HIT_TIMEOUT_TICKS, MULTI_TIMEOUT_TICKS, firstBloodDone, setFirstBloodDone, setKdHistoryObj } from '../../behavior_packs/uhcrun-b/scripts/features/match/State_Game.js';
import { playerStats } from '../../behavior_packs/uhcrun-b/scripts/features/team/State_Team.js';

function resetKillState() {
   // Let pending batcher flushes finish before the timers are dropped, so no
   // module keeps a stale task id across tests.
   __test.advanceTicks(2);
   hitRegistry.clear();
   multiKill.clear();
   killStreak.clear();
   playerCache.clear();
   playerStats.clear();
   setKdHistoryObj(null);
   setFirstBloodDone(false);
   __test.reset();
}

test('hit tracker records the last player hit with a timeout', (t) => {
   t.after(resetKillState);
   resetKillState();

   const killer = makePlayer({ id: 'killer-1', name: 'Alex' });
   const victim = makePlayer({ id: 'victim-1', name: 'Steve' });
   playerCache.set(killer.id, killer);
   playerCache.set(victim.id, victim);

   trackHit(killer, victim, 'entityAttack');
   assert.deepEqual(getRecentHitEntry('victim-1'), {
      attackerId: 'killer-1',
      cause: 'entityAttack',
      damageType: 'entityAttack',
      tick: 0,
      isSelfInflicted: false,
   });
   assert.equal(resolveKiller('victim-1'), killer);

   trackHit(killer, victim, 'entityAttack');
   assert.equal(hitRegistry.size, 1, 'the same tick hit is not recorded twice');

   __test.advanceTicks(HIT_TIMEOUT_TICKS + 1);
   assert.equal(getRecentHitEntry('victim-1'), null, 'an old hit expires');
   assert.equal(resolveKiller('victim-1'), null);
});

test('hit tracker keeps self damage and ignores a stale attacker', (t) => {
   t.after(resetKillState);
   resetKillState();

   const player = makePlayer({ id: 'self-1' });
   playerCache.set(player.id, player);

   trackHit(player, player, 'fall');
   const entry = getRecentHitEntry('self-1');
   assert.equal(entry.attackerId, null);
   assert.equal(entry.isSelfInflicted, true);
   assert.equal(resolveKiller('self-1'), null);

   const attacker = makePlayer({ id: 'attacker-1' });
   playerCache.set(attacker.id, attacker);
   trackHit(attacker, player, 'entityAttack');
   __test.advanceTicks(HIT_TIMEOUT_TICKS + 1);
   trackHit(null, player, 'lava');
   const stale = getRecentHitEntry('self-1');
   assert.equal(stale.attackerId, undefined, 'an expired attacker does not survive an environment hit');
   assert.equal(stale.cause, 'lava');
});

test('handlerHit drops orphan and expired victims', (t) => {
   t.after(resetKillState);
   resetKillState();

   const player = makePlayer({ id: 'clean-1' });
   trackHit(null, player, 'fall');
   handlerHit();
   assert.equal(hitRegistry.size, 0, 'a victim that left the cache is removed');

   playerCache.set(player.id, player);
   trackHit(null, player, 'fall');
   handlerHit();
   assert.equal(hitRegistry.size, 1);

   __test.advanceTicks(HIT_TIMEOUT_TICKS + 1);
   handlerHit();
   assert.equal(hitRegistry.size, 0);
});

test('death UI resolves the killer and the environment cause', (t) => {
   t.after(resetKillState);
   resetKillState();

   const killer = makePlayer({ id: 'dk-1', name: 'Alex' });
   const victim = makePlayer({ id: 'dv-1', name: 'Steve' });
   playerCache.set(killer.id, killer);
   playerCache.set(victim.id, victim);

   assert.equal(resolveDeathCause('dv-1'), 'environment');
   assert.deepEqual(getDeathDisplayInfo(victim), { isPlayerKill: false, cause: 'environment', text: 'died' });

   trackHit(killer, victim, 'entityAttack');
   assert.equal(resolveDeathCause('dv-1'), 'player');
   assert.deepEqual(getDeathDisplayInfo(victim), { isPlayerKill: true, text: 'Alex' });

   const messages = [];
   const sounds = [];
   victim.sendMessage = (text) => messages.push(text);
   victim.playSound = (sound) => sounds.push(sound);
   playerStats.set(victim.id, { kills: 2, deaths: 3 });
   sendDeathMessage(victim, getDeathDisplayInfo(victim));
   __test.advanceTicks(2);

   assert.equal(sounds.length, 1);
   assert.equal(messages.length, 1);
   assert.ok(messages[0].includes('YOU DIED'));
   assert.ok(messages[0].includes('Killed by'));
   assert.ok(messages[0].includes('Kills: §c2'));
});

test('kill announcer caps multi kills and keeps the streak', (t) => {
   t.after(resetKillState);
   resetKillState();

   const killer = makePlayer({ id: 'mk-1', name: '§cAlex' });
   __test.worldPlayers.push(killer);
   refreshPlayerCaches();

   const messages = [];
   const originalSend = world.sendMessage;
   world.sendMessage = (text) => messages.push(text);
   try {
      for (let i = 0; i < 7; i++) handleMultiKill(killer);
      __test.advanceTicks(2);
   } finally {
      world.sendMessage = originalSend;
   }

   assert.equal(multiKill.get('mk-1').count, 7);
   assert.ok(messages.some((text) => text.includes('ACE')), 'the display caps at ACE');
   assert.ok(messages.every((text) => !text.includes('§cAlex')), 'colour codes are stripped from the name');

   killStreak.delete('mk-1');
   handleKillStreak(killer);
   handleKillStreak(killer);
   assert.equal(killStreak.get('mk-1'), 2);

   __test.advanceTicks(MULTI_TIMEOUT_TICKS + 1);
   handleMultiKill(killer);
   assert.equal(multiKill.get('mk-1').count, 1, 'the multi kill window resets');
});

test('first blood fires once and pair history needs a live pair', (t) => {
   t.after(resetKillState);
   resetKillState();

   const killer = makePlayer({ id: 'fb-1', name: 'Alex' });
   const victim = makePlayer({ id: 'fb-2', name: 'Steve' });
   __test.worldPlayers.push(killer);
   refreshPlayerCaches();

   const messages = [];
   const originalSend = world.sendMessage;
   world.sendMessage = (text) => messages.push(text);
   try {
      assert.equal(firstBloodDone, false);
      handleFirstBlood(killer, victim);
      assert.equal(firstBloodDone, true);
      handleFirstBlood(killer, victim);
      __test.advanceTicks(2);
   } finally {
      world.sendMessage = originalSend;
   }

   assert.equal(messages.length, 2, 'one toast and one chat line, sent once');
   assert.equal(messages.filter((text) => text.includes('FIRST BLOOD')).length, 2);

   const scores = [];
   setKdHistoryObj({ addScore: (key, amount) => scores.push({ key, amount }) });
   incrementPairHistory(killer, victim);
   assert.deepEqual(scores, [{ key: 'Kill: Alex | Victim : Steve', amount: 1 }]);

   incrementPairHistory(killer, makePlayer({ id: 'fb-3', isValid: false }));
   assert.equal(scores.length, 1, 'an invalid victim is ignored');

   resetAnnouncer();
   assert.equal(multiKill.size, 0);
   assert.equal(killStreak.size, 0);
   assert.equal(firstBloodDone, false);
});
