import { system } from '@minecraft/server';
import { HandlerCustomCommands } from '../commands/CustomCommands.js';
import { renderBoard } from '../features/leaderboard/LeaderboardManager.js';
import { mergeLegacyStatScores } from '../features/stats/StatsManager.js';
import { HandlerStartupStats, HandlerStartupTeam } from '../features/team/TeamManager.js';
import { runEventHandlers, safeTask } from '../shared/Util.js';

const startupHandlers = [HandlerCustomCommands];

system.beforeEvents.startup.subscribe((init) => {
   runEventHandlers(startupHandlers, init);
});

system.run(safeTask('Leaderboard', renderBoard));
system.run(safeTask('TeamManager', HandlerStartupTeam));
system.run(safeTask('StatsManager', HandlerStartupStats));
system.run(safeTask('StatsManager', mergeLegacyStatScores));
