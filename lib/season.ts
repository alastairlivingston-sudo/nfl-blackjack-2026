/**
 * Which season is which, worked out from the calendar rather than from env
 * vars somebody has to remember to change (PLAN.md Session 15). A season goes
 * live the moment its Week 1 kicks off and stays live until the next one does;
 * after that it's an archive. Kickoffs come from the `season_schedule` table,
 * which the daily cron fills in from ESPN (see season-state.ts for the DB side).
 */

/** The first season played in this app. Always live until its successor kicks off. */
export const FIRST_SEASON = 2026;

/** Sign-ups for the next season open on 1 December of the live one. */
const SIGN_UP_OPENS_MONTH = 11; // zero-based

export interface SeasonState {
  /** Season on the scoreboard. Its lineups are always locked and public. */
  live: number;
  /** Season people can sign up for. Its lineups are private and editable. */
  next: number;
  /** When `next` locks and takes over as `live`. */
  nextKickoff: Date;
  /** False while `nextKickoff` is our estimate (the NFL publishes in mid-May). */
  kickoffConfirmed: boolean;
  signUpOpen: boolean;
}

/**
 * Stand-in until the real schedule is out: 8pm US Eastern on the Wednesday
 * after Labor Day, the earliest slot the NFL has used recently (2026 opened
 * then; most years it's the Thursday). Early on purpose: locking a day soon is
 * a nuisance, locking after a game has been played is unfair.
 */
export function estimatedKickoff(season: number): Date {
  const sept1 = new Date(Date.UTC(season, 8, 1)).getUTCDay();
  const laborDay = 1 + ((8 - sept1) % 7);
  return new Date(Date.UTC(season, 8, laborDay + 3)); // Wed 8pm EDT = Thu 00:00 UTC
}

export function seasonStateAt(now: Date, kickoffs: ReadonlyMap<number, Date>): SeasonState {
  const kickoff = (season: number) => kickoffs.get(season) ?? estimatedKickoff(season);
  let live = FIRST_SEASON;
  while (now >= kickoff(live + 1)) live++;
  const next = live + 1;
  return {
    live,
    next,
    nextKickoff: kickoff(next),
    kickoffConfirmed: kickoffs.has(next),
    signUpOpen: now >= new Date(Date.UTC(live, SIGN_UP_OPENS_MONTH, 1)),
  };
}

/** Final 2025 stats power the 21 Generator (PLAN.md "21 Generator") — fixed, not env-driven, since it's historical and deterministic. The newest/default season the generator offers. */
export const PLAY_SEASON = 2025;

/**
 * Oldest season the multi-year 21 Generator can ingest. Sleeper's stats +
 * per-week team data are reliable back to 2016; older seasons get patchier, so
 * this bounds the history backfill (scripts/ingest-history.ts). The *available*
 * seasons the UI actually offers come from the DB (queries.ts#listPlaySeasons),
 * so nothing shows until its data is ingested.
 */
export const PLAY_SEASON_MIN = 2016;
