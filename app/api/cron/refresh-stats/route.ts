import { NextResponse } from "next/server";
import { ingestSeason, computeLeaderboard, refreshNextKickoff, refreshRoster, type RosterRefresh } from "@/lib/jobs/refresh";
import { getSeasonState } from "@/lib/season-state";
import { sendCronFailureAlert } from "@/lib/email";

export const maxDuration = 60;

/**
 * Vercel Cron target (see vercel.json). Re-ingests the full season every run
 * rather than tracking "current week" state — Sleeper's stats endpoint is
 * cheap and idempotent (onConflictDoUpdate), so this stays simple and never
 * drifts if a week's stats get corrected after the fact.
 *
 * Vercel's Hobby plan only allows daily cron schedules, so this runs once a
 * day (vercel.json). Session 4 adds an admin "refresh now" button that hits
 * this same route on demand for same-day freshness during game weeks.
 *
 * Also refreshes the player pool (signings, trades, cutdowns) each run — see
 * refreshRoster. That step is deliberately non-fatal: the scoreboard is the
 * critical path, so a Sleeper roster hiccup logs and alerts but still lets the
 * stats ingest and leaderboard compute run.
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { live: season, next, nextKickoff } = await getSeasonState();

  // Next season's lock time. Not fatal: until this lands we lock on an
  // estimate, so only make noise once that's close enough to matter.
  try {
    const kickoff = await refreshNextKickoff();
    if (!kickoff && nextKickoff.getTime() - Date.now() < 14 * 24 * 60 * 60 * 1000) {
      throw new Error(`No ${next} schedule from ESPN yet; lineups will lock on our estimate, ${nextKickoff.toISOString()}`);
    }
  } catch (err) {
    console.error("Kickoff refresh failed (continuing)", err);
    if (nextKickoff.getTime() - Date.now() < 14 * 24 * 60 * 60 * 1000) await sendCronFailureAlert(err);
  }

  let roster: RosterRefresh | null = null;
  try {
    roster = await refreshRoster();
    console.log(
      `Roster refresh: ${roster.rostered} rostered, ${roster.freeAgents} free agents, ${roster.added} added, ${roster.deactivated} deactivated`,
    );
    if (roster.pickedDeactivated.length > 0) {
      // Their picks still stand and still score; this is a prompt to check
      // whether they were really cut or just reclassified by Sleeper.
      console.warn(
        `Roster refresh deactivated players who are in saved lineups: ${roster.pickedDeactivated
          .map((p) => `${p.fullName} (${p.id})`)
          .join(", ")}`,
      );
    }
  } catch (err) {
    console.error("Roster refresh failed (continuing to stats)", err);
    await sendCronFailureAlert(err);
  }

  try {
    await ingestSeason(season);
    const entrantCount = await computeLeaderboard(season);
    return NextResponse.json({ ok: true, season, entrantCount, roster });
  } catch (err) {
    console.error("Stats refresh cron failed", err);
    await sendCronFailureAlert(err);
    return NextResponse.json({ error: "Stats refresh failed" }, { status: 500 });
  }
}
