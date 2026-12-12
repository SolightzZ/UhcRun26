import test from 'node:test';
import assert from 'node:assert/strict';

import { __test } from './mock/minecraft-server.js';
import borderParticle from '../../behavior_packs/uhcrun-b/scripts/features/border/BorderParticle.js';
import { ctx } from '../../behavior_packs/uhcrun-b/scripts/features/border/BorderState.js';
import { makePlayer } from './support.js';

const MAX_PLAYERS = 54;
const MAX_GROUPS_PER_RENDER = 32;
const MAX_PARTICLES_PER_GROUP = 4; // east, west, north, south
const SPAWN_CAP_PER_RENDER = MAX_GROUPS_PER_RENDER * MAX_PARTICLES_PER_GROUP;

// 54 distinct cells along the east wall. Cells whose z sits within the 10 block
// view of the north/south wall are skipped, so every group spawns exactly one
// particle (east only) and the counts stay exact.
function makeEastWallPlayers(count, spawns) {
   const cellZs = [];
   for (let cellZ = -29; cellZ <= 29 && cellZs.length < count; cellZ++) {
      const z = cellZ * 16;
      if (Math.abs(z + 200) < 10 || Math.abs(z - 200) < 10) continue;
      cellZs.push(cellZ);
   }
   assert.equal(cellZs.length, count, 'enough distinct cells for ' + count + ' players');

   const dim = {
      id: 'overworld',
      spawnParticle() {
         spawns.push(1);
      },
   };

   const players = [];
   for (let i = 0; i < count; i++) {
      const location = { x: 196, y: 100, z: cellZs[i] * 16 };
      players.push(makePlayer({ id: 'b' + i, location, dimension: dim }));
   }
   return players;
}

function useBigBorder(t) {
   ctx.isRunning = true;
   ctx.borderReady = true;
   ctx.borderRadius = 500;
   ctx.wbBounds = [200, -200, -200, 200];
   ctx.uhcTick = 4;

   borderParticle.renderTickCounter = 0;

   t.after(() => {
      ctx.isRunning = false;
      ctx.borderReady = false;
      ctx.borderRadius = 500;
      ctx.wbBounds = null;
      ctx.uhcTick = 0;
      borderParticle.renderTickCounter = 0;
   });
}

function nextRender(players) {
   ctx.uhcTick += 4;
   borderParticle.particleRendererTick(players);
}

test('54 players: the border is split into two windows of 32 + 22 groups', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const spawns = [];
   const players = makeEastWallPlayers(MAX_PLAYERS, spawns);
   useBigBorder(t);

   nextRender(players);
   const first = spawns.length;

   nextRender(players);
   const second = spawns.length - first;

   const bigger = Math.max(first, second);
   const smaller = Math.min(first, second);

   assert.equal(bigger, MAX_GROUPS_PER_RENDER, 'bigger window has 32 groups');
   assert.equal(smaller, MAX_PLAYERS - MAX_GROUPS_PER_RENDER, 'smaller window has 22 groups');
   assert.equal(spawns.length, MAX_PLAYERS, 'each of the 54 groups is drawn exactly once across 2 renders');
});

test('54 players: no render goes over the spawnParticle cap', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const spawns = [];
   const players = makeEastWallPlayers(MAX_PLAYERS, spawns);
   useBigBorder(t);

   let previous = 0;
   for (let render = 0; render < 6; render++) {
      nextRender(players);
      const perRender = spawns.length - previous;
      previous = spawns.length;
      assert.ok(
         perRender <= SPAWN_CAP_PER_RENDER,
         'render ' + render + ' spawned ' + perRender + ', cap ' + SPAWN_CAP_PER_RENDER,
      );
      assert.ok(perRender <= MAX_GROUPS_PER_RENDER, 'render ' + render + ' drew ' + perRender + ' groups, max 32');
   }

   assert.equal(spawns.length, MAX_PLAYERS * 3, '3 full cycles in 6 renders');
});

test('30 players: one window draws the whole list every render', (t) => {
   t.after(() => __test.reset());
   __test.reset();

   const spawns = [];
   const players = makeEastWallPlayers(30, spawns);
   useBigBorder(t);

   nextRender(players);
   assert.equal(spawns.length, 30);
   nextRender(players);
   assert.equal(spawns.length, 60, 'no window rotation needed under 32 groups');
});
