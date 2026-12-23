import type { Metadata } from "next";
import Link from "next/link";
import { Container, Card, Badge } from "@/design";
import { getEnteredEntrants, getScoreboard, getStatsRefreshedAt } from "@/lib/db/queries";
import { getSeasonState } from "@/lib/season-state";
import { NextSeasonCard } from "../NextSeasonCard";
import { LiveRefresh } from "./LiveRefresh";
import { ScoreboardList } from "./ScoreboardList";

/** Date + time in UK (Europe/London) time, e.g. "3 Jul 2026, 14:05". */
function formatUkTime(d: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

export const metadata: Metadata = {
  title: "Scoreboard · Touchdown Blackjack",
};

// Leaderboard is precomputed by the daily cron (and every 10 minutes during
// Sunday RedZone — see LiveRefresh); ISR keeps reads off the DB for concurrent
// viewers (see PLAN.md "Scalability for ~1,000 users").
export const revalidate = 60;

export default async function ScoreboardPage() {
  const { live } = await getSeasonState();
  const rows = await getScoreboard(live);
  // A season goes live at kickoff but its first standings are written by the
  // next cron run, so until then show who's in rather than an empty board.
  const entered = rows.length === 0 ? await getEnteredEntrants(live) : [];
  const refreshedAt = rows.length > 0 ? await getStatsRefreshedAt() : null;

  return (
    <Container className="space-y-6 py-8">
      <header>
        <p className="text-sm font-semibold uppercase tracking-widest text-violet-300">{live} Season</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Scoreboard</h1>
        <p className="mt-2 text-muted">
          Lineups are locked — totals update once a day, and every 10 minutes during Sunday RedZone.
        </p>
        {refreshedAt ? (
          <p className="mt-1 text-xs text-muted">
            Stats last refreshed: {formatUkTime(refreshedAt)} (UK time)
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <LiveRefresh />
          <Link href="/players" className="text-sm font-medium text-violet-300 hover:text-white">
            Who picked who? Search players →
          </Link>
        </div>
      </header>

      <NextSeasonCard />

      {entered.length > 0 ? (
        <Card className="divide-y divide-border p-0">
          <p className="px-4 py-3 text-sm text-muted">We&apos;ve kicked off! Standings appear after the first daily update.</p>
          {entered.map((row, i) => (
            <div key={row.entrantId} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="w-6 shrink-0 text-right text-sm font-bold tabular-nums text-muted">{i + 1}</span>
                <span className="truncate font-semibold">{row.displayName}</span>
              </div>
              <Badge>Entered</Badge>
            </div>
          ))}
        </Card>
      ) : (
        <ScoreboardList rows={rows} />
      )}
    </Container>
  );
}
