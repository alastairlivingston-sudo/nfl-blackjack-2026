/** CLI wrapper for lib/jobs/refresh.ts#computeLeaderboard. npm run leaderboard:compute */
import { computeLeaderboard } from "../lib/jobs/refresh";
import { liveSeason } from "../lib/season-state";

async function main() {
  const count = await computeLeaderboard(await liveSeason());
  console.log(count === 0 ? "No fully-submitted entrants yet." : `Recomputed leaderboard for ${count} entrants.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
