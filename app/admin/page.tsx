import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { isAdminEmail } from "@/lib/admin";
import { getAdminStats, getGeneratorLeaderboard, listFeedback, listPlaySeasons } from "@/lib/db/queries";
import { FIRST_SEASON, PLAY_SEASON, PLAY_SEASON_MIN } from "@/lib/season";
import { getSeasonState } from "@/lib/season-state";
import { Card, CardTitle, CardSubtitle, Container } from "@/design";
import { RefreshButton } from "./RefreshButton";
import { RosterRefreshButton } from "./RosterRefreshButton";
import { HistoryBackfill } from "./HistoryBackfill";
import { FeedbackStatusSelect } from "./FeedbackStatusSelect";
import { GeneratorScoreList } from "./GeneratorScoreList";

// Matches the cron route's budget — the manual "refresh now" button calls the
// same ingestSeason job, which without this falls back to Vercel's default
// (much shorter) function timeout and can get killed mid-ingest with no alert.
export const maxDuration = 60;

export default async function AdminPage() {
  const session = await auth();
  if (!isAdminEmail(session?.user?.email)) redirect("/");

  const { live, next, nextKickoff, kickoffConfirmed } = await getSeasonState();
  const [stats, nextStats] = await Promise.all([getAdminStats(live), getAdminStats(next)]);
  const exportable = Array.from({ length: live - FIRST_SEASON + 1 }, (_, i) => live - i);
  const feedbackRows = await listFeedback();
  const [easyScores, hardScores] = await Promise.all([
    getGeneratorLeaderboard("easy"),
    getGeneratorLeaderboard("hard"),
  ]);

  // Past seasons the 21 Generator can offer, and which are already loaded.
  const pastSeasons = Array.from(
    { length: PLAY_SEASON - PLAY_SEASON_MIN },
    (_, i) => PLAY_SEASON_MIN + i,
  );
  const loadedSeasons = (await listPlaySeasons()).filter((s) => s < PLAY_SEASON);

  return (
    <Container className="space-y-4 py-8">
      <Card>
        <CardTitle>Admin</CardTitle>
        <CardSubtitle>
          {live} is live: {stats.submittedCount} of {stats.entrantCount} profiles have a full lineup.
        </CardSubtitle>
      </Card>

      <Card>
        <CardTitle>{next} sign-ups</CardTitle>
        <CardSubtitle>
          {nextStats.entrantCount} signed up, {nextStats.submittedCount} with a full team of 5. Link to
          share: <span className="text-foreground">/{next}</span>
        </CardSubtitle>
        <CardSubtitle className="mt-2">
          Locks and goes live by itself at {nextKickoff.toISOString().slice(0, 16).replace("T", " ")} UTC
          {kickoffConfirmed
            ? " (confirmed)."
            : " (our estimate; the real kickoff replaces it once the NFL publishes the schedule in May)."}{" "}
          {live} then moves to /{live}.
        </CardSubtitle>
      </Card>

      <Card>
        <CardTitle>Stats refresh</CardTitle>
        <CardSubtitle>Pulls the latest Sleeper stats and recomputes the leaderboard now.</CardSubtitle>
        <div className="mt-3">
          <RefreshButton />
        </div>
      </Card>

      <Card>
        <CardTitle>Roster refresh</CardTitle>
        <CardSubtitle>
          Pulls today&apos;s NFL rosters into the player pool — new signings and trades become
          pickable, players no longer on a roster stop being offered. Runs nightly with the stats
          cron; this is for when a move needs to land sooner. Nothing is ever deleted, so saved
          lineups and past scoring are untouched.
        </CardSubtitle>
        <div className="mt-3">
          <RosterRefreshButton />
        </div>
      </Card>

      <Card>
        <CardTitle>21 Generator — past seasons</CardTitle>
        <CardSubtitle>
          Load a completed season so the 21 Generator can offer it (imports that year&apos;s scorers,
          non-passing TDs and per-season teams from Sleeper). One season per click; already-loaded
          seasons show a ✓. Safe to re-run.
        </CardSubtitle>
        <div className="mt-3">
          <HistoryBackfill seasons={pastSeasons} loadedInitial={loadedSeasons} />
        </div>
      </Card>

      <Card>
        <CardTitle>21 Generator leaderboard</CardTitle>
        <CardSubtitle>
          Remove an individual run from the speed hall of fame (e.g. someone who&apos;d rather not be
          listed). Deletes one entry at a time — tap Remove, then Confirm. This is the only place runs
          can be removed; the public <span className="text-foreground">/play/leaderboard</span> has no
          controls.
        </CardSubtitle>
        <div className="mt-4 space-y-4">
          <div>
            <p className="text-sm font-semibold text-foreground">Easy mode</p>
            <GeneratorScoreList rows={easyScores} />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">Hard mode</p>
            <GeneratorScoreList rows={hardScores} />
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle>Export entrants</CardTitle>
        <CardSubtitle>
          Downloads a CSV of every entrant with a full lineup — display name, social handle,
          consent, donation and age flags, and their 5 picks. Email is not included.
        </CardSubtitle>
        <div className="mt-3 flex flex-wrap gap-2">
          {exportable.map((season) => (
            <a
              key={season}
              href={`/admin/export?season=${season}`}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-border bg-surface-2 px-4 text-sm font-semibold text-foreground transition hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Download {season} CSV
            </a>
          ))}
        </div>
      </Card>

      <Card>
        <CardTitle>Feedback</CardTitle>
        <CardSubtitle>{feedbackRows.length} submissions, newest first.</CardSubtitle>
        <div className="mt-3 space-y-2">
          {feedbackRows.length === 0 ? (
            <p className="text-sm text-muted">Nothing yet.</p>
          ) : (
            feedbackRows.map((f) => (
              <div key={f.id} className="rounded-xl border border-border bg-surface-2 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="text-xs text-muted">
                    {f.email ?? "anonymous"}
                    {f.context ? ` · ${f.context}` : ""}
                  </div>
                  <FeedbackStatusSelect id={f.id} status={f.status} />
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm">{f.message}</p>
              </div>
            ))
          )}
        </div>
      </Card>
    </Container>
  );
}
