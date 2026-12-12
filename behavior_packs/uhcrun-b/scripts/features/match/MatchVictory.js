// Pure victory evaluator behind the Match lifecycle interface.
//
// This module never imports the Match lifecycle module: the caller passes
// players + a team lookup in, and gets an outcome back. All side effects
// (stopGameLoop, rank writes, broadcasts, particles, end countdown) live
// with the caller (MatchManager), so the dependency points one way:
// MatchManager -> MatchVictory, never back.
class UhcMatchManagerVictory {
   aliveTeamsSet = new Set();
   _prevAliveTeams = new Set();

   // players: array-like of player objects. getTeam(player) -> team tag or null.
   // Returns { outcome: 'none'|'win'|'draw', winTag, eliminated: [{ teamId, placement }] }.
   evaluate(players, getTeam) {
      const list = players ?? [];
      if (!list.length) return { outcome: 'draw', winTag: null, eliminated: [] };

      // Scan every player before deciding. The old early exit stopped at the
      // second team, so _prevAliveTeams held only two teams and every other
      // team's elimination (and placement points) was lost.
      const alive = new Set();
      for (let i = 0; i < list.length; i++) {
         const tag = getTeam(list[i]);
         if (tag) alive.add(tag);
      }

      const eliminated = this._eliminatedSince(alive);
      this.aliveTeamsSet = alive;

      if (alive.size > 1) {
         this._prevAliveTeams = new Set(alive);
         return { outcome: 'none', winTag: null, eliminated };
      }

      this._prevAliveTeams.clear();
      if (alive.size === 1) {
         return { outcome: 'win', winTag: alive.values().next().value, eliminated };
      }
      return { outcome: 'draw', winTag: null, eliminated };
   }

   // Teams that died in the same evaluation share the same "alive" count, so
   // they are ranked in team-id order. Without this, two teams lost in one tick
   // both got placement alive.size + 1 and the placement points doubled up.
   _eliminatedSince(alive) {
      if (this._prevAliveTeams.size === 0) return [];

      const dropped = [];
      this._prevAliveTeams.forEach((teamId) => {
         if (!alive.has(teamId)) dropped.push(teamId);
      });
      dropped.sort();

      const out = [];
      for (let i = 0; i < dropped.length; i++) {
         out.push({ teamId: dropped[i], placement: alive.size + 1 + i });
      }
      return out;
   }

   reset() {
      this.aliveTeamsSet.clear();
      this._prevAliveTeams.clear();
   }
}

export default new UhcMatchManagerVictory();
