import test from 'node:test';
import assert from 'node:assert/strict';

import { calcKD, calcPlacementPoints, getRankTier } from '../../behavior_packs/uhcrun-b/scripts/features/rank/RankTiers.js';

test('calcKD divides when there are deaths', () => {
   assert.equal(calcKD(10, 4), 2.5);
   assert.equal(calcKD(0, 4), 0);
});

test('calcKD returns kills when there are no deaths', () => {
   assert.equal(calcKD(7, 0), 7);
   assert.equal(calcKD(0, 0), 0);
});

test('getRankTier is Unranked without games', () => {
   assert.equal(getRankTier(10, 0).name, 'Unranked');
   assert.equal(getRankTier(10, -1).name, 'Unranked');
});

test('getRankTier follows the KD thresholds', () => {
   const cases = [
      [0, 'Bronze'],
      [0.99, 'Bronze'],
      [1, 'Silver'],
      [1.99, 'Silver'],
      [2, 'Gold'],
      [2.99, 'Gold'],
      [3, 'Diamond'],
      [3.99, 'Diamond'],
      [4, 'Master'],
      [99, 'Master'],
   ];

   for (let i = 0; i < cases.length; i++) {
      assert.equal(getRankTier(cases[i][0], 1).name, cases[i][1], 'kd=' + cases[i][0]);
   }
});

test('getRankTier gives each tier a color', () => {
   assert.equal(getRankTier(2, 1).color, '§e');
});

test('calcPlacementPoints maps top 5 places', () => {
   assert.equal(calcPlacementPoints(1), 5);
   assert.equal(calcPlacementPoints(0), 5);
   assert.equal(calcPlacementPoints(2), 4);
   assert.equal(calcPlacementPoints(3), 3);
   assert.equal(calcPlacementPoints(4), 2);
   assert.equal(calcPlacementPoints(5), 1);
   assert.equal(calcPlacementPoints(54), 1);
});
