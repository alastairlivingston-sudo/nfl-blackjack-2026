const SLEEPER_BASE = "https://api.sleeper.app/v1";

export interface WeekStats {
  playerId: string;
  rushTd: number;
  recTd: number;
  returnTd: number;
  recoveryTd: number;
}

/**
 * Non-passing TDs for every player in one NFL week. Sleeper returns a flat
 * map of player_id -> stat object. The scoring unit is rushing + receiving +
 * return + recovery: rush_td, rec_td, st_td (a skill player's kick/punt-return
 * TD is attributed to st_td; kr_td/pr_td are team-level aggregates we ignore),
 * and fum_rec_td (fumble-recovery TD).
 */
export async function fetchWeekStats(season: number, week: number): Promise<WeekStats[]> {
  // Without a timeout, a hung Sleeper request can run past the cron route's
  // own maxDuration — the platform kills the function before our catch block
  // (and its failure alert email) ever runs, so the scoreboard goes stale
  // with nobody notified.
  const res = await fetch(`${SLEEPER_BASE}/stats/nfl/regular/${season}/${week}`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`Sleeper stats request failed for ${season} week ${week}: ${res.status}`);
  }
  const raw: Record<
    string,
    { rush_td?: number; rec_td?: number; st_td?: number; fum_rec_td?: number }
  > = await res.json();

  return Object.entries(raw).map(([playerId, stats]) => ({
    playerId,
    rushTd: stats.rush_td ?? 0,
    recTd: stats.rec_td ?? 0,
    returnTd: stats.st_td ?? 0,
    recoveryTd: stats.fum_rec_td ?? 0,
  }));
}

/**
 * The NFL week Sleeper considers current, or null outside the regular season
 * (preseason, playoffs, offseason) — the RedZone auto-refresh only re-ingests
 * this one week, which keeps each run a couple of requests instead of the
 * daily cron's full 18-week sweep.
 */
export async function fetchCurrentRegularWeek(season: number): Promise<number | null> {
  const res = await fetch(`${SLEEPER_BASE}/state/nfl`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Sleeper state request failed: ${res.status}`);
  const state: { week?: number; season?: string; season_type?: string } = await res.json();
  if (state.season_type !== "regular" || Number(state.season) !== season) return null;
  const week = Number(state.week);
  return Number.isInteger(week) && week >= 1 && week <= 18 ? week : null;
}

const SLEEPER_PLAYERS_URL = "https://api.sleeper.app/v1/players/nfl";
const ELIGIBLE_POSITIONS = new Set(["QB", "RB", "WR", "TE"]);

export interface DumpPlayer {
  id: string;
  fullName: string;
  position: string;
  searchName: string;
}

/** A skill-position player currently carried on an NFL roster. */
export interface RosterPlayer extends DumpPlayer {
  team: string;
}

/**
 * Floor for a plausible league-wide skill-position roster. 32 teams carry
 * ~20-25 QB/RB/WR/TE each in-season (more in camp), so a payload under this is
 * a broken/partial Sleeper response, not a real transaction day. `refreshRoster`
 * relies on this: it deactivates everyone missing from the returned roster, so
 * a truncated payload without this guard would empty the pickable pool.
 */
const MIN_ROSTERED = 400;

type RawDumpPlayer = {
  player_id: string;
  full_name?: string;
  first_name?: string;
  last_name?: string;
  position: string | null;
  fantasy_positions?: string[] | null;
  team?: string | null;
  status?: string | null;
  news_updated?: number | null;
};

/**
 * The QB/RB/WR/TE label to store for a player, or null if they can't be picked.
 *
 * Sleeper's `position` is a single *primary* label, and it doesn't always match
 * how the player is used on offence:
 *  - Two-way players carry their defensive label. Travis Hunter is `position:
 *    "DB"` with `fantasy_positions: ["DB", "WR"]` and a WR depth-chart slot —
 *    on `position` alone he silently dropped out of the pool (and out of
 *    already-saved lineups' team labels) the first time Sleeper reclassified him.
 *  - Fullbacks are `position: "FB"` with `fantasy_positions: ["RB"]`, yet the
 *    likes of Juszczyk and Ingold are genuine goal-line receiving threats.
 *
 * So fall back to the first eligible `fantasy_positions` entry, which is
 * Sleeper's own answer to "where does this player score from". Anyone who can
 * plausibly score a non-passing TD on offence is pickable; nobody else is.
 */
function eligiblePosition(p: RawDumpPlayer): string | null {
  if (p.position && ELIGIBLE_POSITIONS.has(p.position)) return p.position;
  return (p.fantasy_positions ?? []).find((pos) => ELIGIBLE_POSITIONS.has(pos)) ?? null;
}

async function fetchDump(): Promise<RawDumpPlayer[]> {
  const res = await fetch(SLEEPER_PLAYERS_URL, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) {
    throw new Error(`Sleeper players request failed: ${res.status} ${res.statusText}`);
  }
  const raw: Record<string, RawDumpPlayer> = await res.json();
  return Object.values(raw);
}

function toDumpPlayer(p: RawDumpPlayer): DumpPlayer | null {
  const position = eligiblePosition(p);
  if (!position) return null;
  const fullName = p.full_name ?? `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim();
  if (!fullName) return null;
  return { id: p.player_id, fullName, position, searchName: fullName.toLowerCase() };
}

/**
 * The full Sleeper player dump, filtered to the pickable positions (QB/RB/WR/TE)
 * regardless of active status — unlike `fetchRoster`, which also requires a
 * current NFL team. The 21 Generator's historical seasons need players who have
 * since retired/moved on (e.g. a 2016 scorer), so this keeps *any* skill-position
 * player Sleeper knows about; the per-season team comes from fetchSeasonTeams,
 * not the live roster. `team` is intentionally dropped.
 */
export async function fetchPlayers(): Promise<DumpPlayer[]> {
  const players: DumpPlayer[] = [];
  for (const raw of await fetchDump()) {
    const p = toDumpPlayer(raw);
    if (p) players.push(p);
  }
  if (players.length < 300) {
    // Sanity guard: Sleeper's schema/status values have changed before.
    throw new Error(`Only found ${players.length} players — Sleeper response shape may have changed. Aborting.`);
  }
  return players;
}

/**
 * Out-of-contract players worth offering: Sleeper still calls them active and
 * there's been news on them in the past year. `status` alone isn't enough —
 * it also says "Active" for some 1,700 players long out of the league.
 */
const FREE_AGENT_NEWS_MS = 365 * 24 * 60 * 60 * 1000;

function isFreeAgent(p: RawDumpPlayer, now: number): boolean {
  return !p.team && p.status === "Active" && (p.news_updated ?? 0) > now - FREE_AGENT_NEWS_MS;
}

/**
 * The pickable pool as it stands *today*: every QB/RB/WR/TE carried by an NFL
 * team, plus current free agents. Someone's Sleeper `status` doesn't matter if
 * they have a team: "Inactive" is mostly injured starters (Jalen Hurts, Dec
 * 2026), who are perfectly good picks for next season. This is the live view
 * that moves with signings, trades and cutdowns — `refreshRoster` upserts it
 * into `players` nightly, so it must never return a partial list (see
 * MIN_ROSTERED). Sorted by name so callers can write it out deterministically.
 */
export async function fetchRoster(): Promise<{ roster: RosterPlayer[]; freeAgents: DumpPlayer[] }> {
  const roster: RosterPlayer[] = [];
  const freeAgents: DumpPlayer[] = [];
  const now = Date.now();
  for (const raw of await fetchDump()) {
    const p = toDumpPlayer(raw);
    if (!p) continue;
    if (raw.team) roster.push({ ...p, team: raw.team });
    else if (isFreeAgent(raw, now)) freeAgents.push(p);
  }
  if (roster.length < MIN_ROSTERED) {
    throw new Error(
      `Only found ${roster.length} rostered players (expected >= ${MIN_ROSTERED}) — Sleeper response looks partial. Aborting before touching the pickable pool.`,
    );
  }
  return { roster: roster.sort((a, b) => a.fullName.localeCompare(b.fullName)), freeAgents };
}

const SLEEPER_GRAPHQL = "https://sleeper.com/graphql";
// player_ids per GraphQL request — keeps the query/URL well under any limit
// while still resolving the full ~950-player pool in a handful of round trips.
const TEAM_BATCH = 200;

/**
 * Each player's primary team for a completed season, keyed by Sleeper id.
 *
 * The REST stats endpoint (`fetchWeekStats`) deliberately strips team, so the
 * 21 Generator — which must label a player by the team they actually played for
 * in 2025, not their current (re-imported, 2026-offseason) roster — has to come
 * here: Sleeper's GraphQL weekly stats carry the per-week team. For a player
 * traded mid-season we pick the team they appeared for in the *most* weeks,
 * tie-broken by the later week. This mapping is what the 0009 data migration
 * froze into `players.play_team`.
 */
export async function fetchSeasonTeams(
  season: number,
  playerIds: string[],
  weeks: number[] = Array.from({ length: 18 }, (_, i) => i + 1),
): Promise<Map<string, string>> {
  // For each player: how many weeks on each team, and the latest week seen on
  // each — enough to resolve the dominant team with a deterministic tie-break.
  const counts = new Map<string, Map<string, number>>();
  const lastWeek = new Map<string, Map<string, number>>();

  for (const week of weeks) {
    for (let i = 0; i < playerIds.length; i += TEAM_BATCH) {
      const batch = playerIds.slice(i, i + TEAM_BATCH);
      const rows = await fetchWeekTeams(season, week, batch);
      for (const { playerId, team } of rows) {
        if (!team) continue;
        const byTeam = counts.get(playerId) ?? new Map<string, number>();
        byTeam.set(team, (byTeam.get(team) ?? 0) + 1);
        counts.set(playerId, byTeam);
        const seen = lastWeek.get(playerId) ?? new Map<string, number>();
        seen.set(team, week);
        lastWeek.set(playerId, seen);
      }
    }
  }

  const resolved = new Map<string, string>();
  for (const [playerId, byTeam] of counts) {
    const max = Math.max(...byTeam.values());
    const tied = [...byTeam].filter(([, n]) => n === max).map(([t]) => t);
    const seen = lastWeek.get(playerId)!;
    resolved.set(playerId, tied.reduce((a, b) => ((seen.get(b) ?? 0) > (seen.get(a) ?? 0) ? b : a)));
  }
  return resolved;
}

async function fetchWeekTeams(
  season: number,
  week: number,
  playerIds: string[],
): Promise<{ playerId: string; team: string | null }[]> {
  const query = `query{ stats_for_players_in_week(sport:"nfl",season:"${season}",category:"stat",season_type:"regular",week:${week},player_ids:${JSON.stringify(
    playerIds,
  )}){ player_id team }}`;

  const res = await fetch(SLEEPER_GRAPHQL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Error(`Sleeper GraphQL request failed for ${season} week ${week}: ${res.status}`);
  }
  const body: {
    data?: { stats_for_players_in_week?: { player_id: string; team: string | null }[] };
    errors?: unknown;
  } = await res.json();
  if (body.errors) {
    throw new Error(`Sleeper GraphQL error for ${season} week ${week}: ${JSON.stringify(body.errors)}`);
  }
  return (body.data?.stats_for_players_in_week ?? []).map((r) => ({
    playerId: r.player_id,
    team: r.team,
  }));
}
