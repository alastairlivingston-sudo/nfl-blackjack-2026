/**
 * In-process integration tests: boots PGlite (real Postgres in WASM), applies
 * the actual drizzle migrations, and exercises the real query + scoring +
 * leaderboard code through `db()`. This covers the "needs a live DB" user
 * stories (QA/feature-tracker.csv) without a Neon connection. Magic-link email
 * delivery and browser UX are still out of scope here.
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "./schema";
import { __setTestDb } from "./client";

// Pin the season the live game scores so currentSeason() is deterministic here.
process.env.NFL_SEASON = "2026";

let client: PGlite;

before(async () => {
  client = new PGlite();
  const orm = drizzle(client, { schema });
  __setTestDb(orm);

  // Apply every committed migration in order, splitting on drizzle's breakpoint.
  const dir = join(process.cwd(), "drizzle");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql") && /^\d{4}_/.test(f)).sort();
  for (const file of files) {
    const sql = readFileSync(join(dir, file), "utf8");
    for (const stmt of sql.split("--> statement-breakpoint")) {
      const trimmed = stmt.trim();
      if (trimmed) await client.exec(trimmed);
    }
  }

  // Minimal player reference data (Sleeper ids as PK, like production).
  await client.exec(`
    insert into players (id, full_name, team, position, active, search_name) values
      ('p1','Alpha Back','SF','RB',true,'alpha back'),
      ('p2','Bravo Wide','DAL','WR',true,'bravo wide'),
      ('p3','Charlie End','KC','TE',true,'charlie end'),
      ('p4','Delta Qub','PHI','QB',true,'delta qub'),
      ('p5','Echo Back','ATL','RB',true,'echo back'),
      ('p6','Foxtrot Wide','SF','WR',true,'foxtrot wide');
  `);
});

import {
  upsertEntrantProfile,
  getEntrantByEmail,
  replacePicks,
  getEnteredEntrants,
  getScoreboard,
  getLineup,
  getPlayer,
  getFinalSeasonTotals,
  insertFeedback,
  countRecentFeedback,
  getAdminStats,
  getTeamPlayersBare,
  listPlayTeams,
  getPlayersByIds,
  listPlaySeasons,
  getSeasonRosters,
  getSeasonTeams,
  insertGeneratorScore,
  getGeneratorLeaderboard,
  countFasterGeneratorScores,
  deleteGeneratorScore,
  listPickablePlayers,
  listPickedPlayers,
  claimJobLease,
  getEarlyEntry,
  getEarlyEntryStats,
  upsertEarlyEntry,
  saveEarlyPicks,
  deleteEarlyEntry,
} from "./queries";
import {
  computeLeaderboard,
  ingestWeek,
  ingestSeason,
  ingestHistoricalSeason,
  refreshRoster,
  refreshLiveWeek,
} from "../jobs/refresh";

async function seedStat(
  playerId: string,
  season: number,
  week: number,
  rush: number,
  rec: number,
  ret = 0,
  recovery = 0,
) {
  await client.exec(
    `insert into player_week_stats (player_id, season, week, rush_td, rec_td, return_td, recovery_td)
     values ('${playerId}', ${season}, ${week}, ${rush}, ${rec}, ${ret}, ${recovery})
     on conflict (player_id, season, week) do update set
       rush_td = excluded.rush_td, rec_td = excluded.rec_td,
       return_td = excluded.return_td, recovery_td = excluded.recovery_td;`,
  );
}

test("E1/E4: entrant + 5-pick lineup persists and sets submittedAt once", async () => {
  const e = await upsertEntrantProfile({ email: "a@x.com", displayName: "Al", tagConsent: false, donationConfirmed: false, ageConfirmed: true });
  await replacePicks(e.id, ["p1", "p2", "p3", "p4", "p5"]);
  const first = await getEntrantByEmail("a@x.com");
  assert.ok(first?.submittedAt, "submittedAt set on first confirm");

  // Editing the lineup must NOT reset the tie-break clock.
  await new Promise((r) => setTimeout(r, 5));
  await replacePicks(e.id, ["p1", "p2", "p3", "p4", "p6"]);
  const second = await getEntrantByEmail("a@x.com");
  assert.equal(second?.submittedAt?.getTime(), first?.submittedAt?.getTime(), "submittedAt unchanged on edit");
});

test("F4: one lineup per email regardless of casing", async () => {
  const e1 = await upsertEntrantProfile({ email: "Case@X.com", displayName: "First", tagConsent: false, donationConfirmed: false, ageConfirmed: true });
  const e2 = await upsertEntrantProfile({ email: "case@x.com", displayName: "Second", tagConsent: false, donationConfirmed: false, ageConfirmed: true });
  assert.equal(e1.id, e2.id, "same row reused across casings");
  const found = await getEntrantByEmail("CASE@x.COM");
  assert.equal(found?.displayName, "Second", "lookup is case-insensitive and saw the update");
});

test("S1: pre-lock entered list shows submitted entrants immediately (no cron needed)", async () => {
  const entered = await getEnteredEntrants();
  const names = entered.map((e) => e.displayName);
  assert.ok(names.includes("Al"), "submitted entrant appears without any leaderboard compute");
});

test("ST3/ST4: stats season isolation + computeLeaderboard ranking", async () => {
  // 2026 (live): Al's lineup p1,p2,p3,p4,p6 -> give totals summing to 21, all >=1.
  await seedStat("p1", 2026, 1, 6, 0); // 6
  await seedStat("p2", 2026, 1, 0, 5); // 5
  await seedStat("p3", 2026, 1, 0, 4); // 4
  await seedStat("p4", 2026, 1, 3, 0); // 3
  await seedStat("p6", 2026, 1, 0, 3); // 3  => total 21, blackjack, valid
  // 2025 (play season): different numbers for the same player to prove isolation.
  await seedStat("p1", 2025, 1, 1, 0);

  const n = await computeLeaderboard(2026);
  assert.equal(n, 1, "one ranked entrant");

  const board = await getScoreboard();
  assert.equal(board.length, 1);
  assert.equal(board[0].totalTd, 21);
  assert.equal(board[0].state, "blackjack");
  assert.equal(board[0].valid, true);
  assert.equal(board[0].rank, 1);

  const totals2025 = await getFinalSeasonTotals(2025);
  assert.equal(totals2025.get("p1"), 1, "2025 total isolated from 2026");
  const player = await getPlayer("p1");
  assert.equal(player?.seasonTotal, 6, "getPlayer uses live season (2026) only");
});

test("S4: getLineup returns the 5 picks with live-season TD totals", async () => {
  const e = await getEntrantByEmail("a@x.com");
  const lineup = await getLineup(e!.id);
  assert.equal(lineup.length, 5);
  const p1 = lineup.find((p) => p.playerId === "p1");
  assert.equal(p1?.nonPassingTd, 6);
});

test("F1/F2: feedback persists and is rate-limited server-side by email", async () => {
  await insertFeedback({ email: "fb@x.com", message: "hi", context: "/", ip: "1.2.3.4" });
  const byEmail = await countRecentFeedback({ email: "fb@x.com", ip: null, sinceSeconds: 60 });
  assert.equal(byEmail, 1, "recent submission counted -> would block a second within the window");
  const byIp = await countRecentFeedback({ email: null, ip: "1.2.3.4", sinceSeconds: 60 });
  assert.equal(byIp, 1, "IP dimension also counts");
  const none = await countRecentFeedback({ email: "other@x.com", ip: "9.9.9.9", sinceSeconds: 60 });
  assert.equal(none, 0, "unrelated email/IP not limited");
});

test("ST1/ST2/ST3: ingestWeek upserts known players, drops unknown/team rows, corrects downward", async () => {
  const realFetch = globalThis.fetch;
  const stub = (payload: unknown) => {
    globalThis.fetch = async () => new Response(JSON.stringify(payload), { status: 200 });
  };
  try {
    // Sleeper-shaped payload: 2 known players + an unknown id + a team D/ST row.
    stub({ p1: { rush_td: 2 }, p2: { rec_td: 1 }, NOPE: { rush_td: 5 }, TEAM_SF: { rush_td: 9 } });
    const ingested = await ingestWeek(2099, 1);
    assert.equal(ingested, 2, "unknown id and team row dropped (FK-safe)");
    let res = await client.query<{ player_id: string }>(
      `select player_id from player_week_stats where season=2099 and week=1 order by player_id`,
    );
    assert.deepEqual(res.rows.map((r) => r.player_id), ["p1", "p2"]);

    // Re-run with p1's TD rescinded (now scoreless) — its row must disappear.
    stub({ p2: { rec_td: 1 } });
    const corrected = await ingestWeek(2099, 1);
    assert.equal(corrected, 1);
    res = await client.query<{ player_id: string }>(
      `select player_id from player_week_stats where season=2099 and week=1 order by player_id`,
    );
    assert.deepEqual(res.rows.map((r) => r.player_id), ["p2"], "rescinded p1 removed, p2 kept");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("AD2: admin stats count profiles vs confirmed lineups", async () => {
  const stats = await getAdminStats();
  assert.ok(stats.entrantCount >= 1);
  assert.equal(stats.submittedCount, 1, "only the one entrant with picks is submitted");
});

test("PLAY1: a player traded since import stays grouped/labelled under their frozen 2025 team", async () => {
  // p1 was seeded with team='SF' and play_team is still null (never backfilled).
  // Simulate the 21 Generator's own page.tsx flow: groups must come from the
  // play-season team, not the live `team` column re-imported for 2026.
  let sfRoster = await getTeamPlayersBare("SF");
  assert.ok(sfRoster.some((p) => p.id === "p1"), "p1 groups under SF before any trade/backfill");

  // A live re-import for the 2026 season trades p1 to KC, but play_team is
  // never touched by that import (only the backfill script sets it).
  await client.exec(`update players set team = 'KC' where id = 'p1';`);

  // Without a frozen play_team, p1 would now vanish from SF's /play roster
  // and silently reappear under KC — the exact "spin a team, get a different
  // team's players" bug. Backfill freezes today's value.
  await client.exec(`update players set play_team = 'SF' where id = 'p1' and play_team is null;`);

  sfRoster = await getTeamPlayersBare("SF");
  assert.ok(sfRoster.some((p) => p.id === "p1"), "p1 still groups under SF after the live trade, via play_team");

  const kcRoster = await getTeamPlayersBare("KC");
  assert.ok(!kcRoster.some((p) => p.id === "p1"), "p1 does not leak into KC's play roster despite the live trade");

  const teams = await listPlayTeams();
  assert.ok(teams.includes("SF"), "listPlayTeams reflects the frozen team, not the live one");

  // The reveal screen must show the same team the player was picked under.
  const [revealed] = await getPlayersByIds(["p1"]);
  assert.equal(revealed.playTeam, "SF", "reveal team matches the team the player was spun/picked under");
  assert.equal(revealed.team, "KC", "live `team` column still reflects the real 2026 trade for the live game");
});

test("ST5: totals sum all four non-passing TD categories, not just rush/rec", async () => {
  await client.exec(`
    insert into players (id, full_name, team, position, active, search_name) values
      ('p7','Golf Back','NYJ','RB',true,'golf back'),
      ('p8','Hotel Wide','MIA','WR',true,'hotel wide'),
      ('p9','India End','BUF','TE',true,'india end'),
      ('p10','Juliet Back','LAR','RB',true,'juliet back'),
      ('p11','Kilo Wide','SEA','WR',true,'kilo wide');
  `);

  // p7 alone racks up all four categories across two weeks — if any category
  // were dropped from an aggregation site, this total would come up short.
  await seedStat("p7", 2026, 2, 2, 0, 0, 0); // rush_td=2
  await seedStat("p7", 2026, 3, 0, 3, 0, 0); // rec_td=3
  await seedStat("p7", 2026, 4, 0, 0, 1, 0); // return_td=1 (Sleeper st_td)
  await seedStat("p7", 2026, 5, 0, 0, 0, 1); // recovery_td=1 (Sleeper fum_rec_td)
  await seedStat("p8", 2026, 2, 0, 5, 0, 0);
  await seedStat("p9", 2026, 2, 0, 4, 0, 0);
  await seedStat("p10", 2026, 2, 3, 0, 0, 0);
  await seedStat("p11", 2026, 2, 0, 3, 0, 0); // 5+4+3+3=15, plus p7's 7 => 22 total (bust)

  const e = await upsertEntrantProfile({
    email: "st5@x.com",
    displayName: "St5",
    tagConsent: false,
    donationConfirmed: false,
    ageConfirmed: true,
  });
  await replacePicks(e.id, ["p7", "p8", "p9", "p10", "p11"]);

  const player = await getPlayer("p7");
  assert.equal(player?.seasonTotal, 7, "rush + rec + return + recovery all counted for one player");

  await computeLeaderboard(2026);
  const lineup = await getLineup(e.id);
  const p7Row = lineup.find((p) => p.playerId === "p7");
  assert.equal(p7Row?.nonPassingTd, 7, "getLineup also sums all four categories");

  const board = await getScoreboard();
  const entry = board.find((b) => b.entrantId === e.id);
  assert.equal(entry?.totalTd, 22, "leaderboard total reflects every category, not just rush/rec");
  assert.equal(entry?.state, "bust");
});

test("SB1: scoreboard sinks every over-21 lineup (valid or invalid) below the rest", async () => {
  // Fixture rows written straight into the leaderboard so we can cover an
  // invalid lineup that is also over 21 (state "invalid", not "bust").
  const mk = async (email: string, name: string) =>
    upsertEntrantProfile({ email, displayName: name, tagConsent: false, donationConfirmed: false, ageConfirmed: true });
  const short = await mk("sb-short@x.com", "SbShort");
  const invalidLow = await mk("sb-invlow@x.com", "SbInvalidLow");
  const invalidBust = await mk("sb-invbust@x.com", "SbInvalidBust");
  const bigBust = await mk("sb-bigbust@x.com", "SbBigBust");
  await client.exec(`
    insert into leaderboard (entrant_id, total_td, state, valid, rank) values
      ('${short.id}', 18, 'short', true, null),
      ('${invalidLow.id}', 12, 'invalid', false, null),
      ('${invalidBust.id}', 23, 'invalid', false, null),
      ('${bigBust.id}', 30, 'bust', true, null);
  `);

  const board = await getScoreboard();
  const firstBust = board.findIndex((r) => r.totalTd > 21);
  assert.ok(firstBust > 0, "there are non-bust rows ahead of the busts");
  assert.ok(
    board.slice(firstBust).every((r) => r.totalTd > 21),
    "nothing at or under 21 appears after the first bust",
  );
  const bustTotals = board.slice(firstBust).map((r) => r.totalTd);
  assert.deepEqual(bustTotals, [...bustTotals].sort((a, b) => a - b), "busts ordered closest to 21 first");
  assert.ok(
    board.findIndex((r) => r.entrantId === invalidBust.id) > board.findIndex((r) => r.entrantId === invalidLow.id),
    "invalid-and-over-21 sinks below invalid-under-21",
  );

  await client.exec(`delete from leaderboard where entrant_id in ('${short.id}','${invalidLow.id}','${invalidBust.id}','${bigBust.id}');`);
});

test("ST6: ingestSeason's default week range covers exactly weeks 1-18, no more no less", async () => {
  const realFetch = globalThis.fetch;
  const requestedWeeks: number[] = [];
  globalThis.fetch = async (url: RequestInfo | URL) => {
    const match = String(url).match(/\/stats\/nfl\/regular\/\d+\/(\d+)$/);
    if (match) requestedWeeks.push(Number(match[1]));
    return new Response(JSON.stringify({}), { status: 200 }); // no scoring players
  };
  try {
    await ingestSeason(2097);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(
    requestedWeeks,
    Array.from({ length: 18 }, (_, i) => i + 1),
    "a full-season refresh hits every week 1-18 in order, so a corrected earlier week is never skipped",
  );
});

test("MY1: multi-year read path groups rosters and totals by the picked season", async () => {
  // Simulate a backfilled season 2090 directly (no network): per-season teams +
  // that year's weekly non-passing TDs. This is exactly the state the /play
  // generator reads for a historical year.
  await client.exec(`
    insert into player_season_team (player_id, season, team) values
      ('p1', 2090, 'DEN'), ('p2', 2090, 'DEN'), ('p3', 2090, 'LV');
  `);
  await seedStat("p1", 2090, 1, 4, 0); // 4
  await seedStat("p2", 2090, 1, 0, 2); // 2
  await seedStat("p3", 2090, 1, 0, 0, 1, 0); // 1 (return TD)

  const rosters = await getSeasonRosters(2090);
  assert.deepEqual(
    (rosters.get("DEN") ?? []).map((p) => p.id).sort(),
    ["p1", "p2"],
    "players grouped under the team they were on that season",
  );
  assert.deepEqual((rosters.get("LV") ?? []).map((p) => p.id), ["p3"]);

  const totals = await getFinalSeasonTotals(2090);
  assert.equal(totals.get("p1"), 4);
  assert.equal(totals.get("p3"), 1, "return TD counted in the season total");

  const teams = await getSeasonTeams(2090, ["p1", "p3"]);
  assert.equal(teams.get("p1"), "DEN");
  assert.equal(teams.get("p3"), "LV");

  const seasons = await listPlaySeasons();
  assert.ok(seasons.includes(2090), "the backfilled season is offered by the generator");
  assert.deepEqual(seasons, [...seasons].sort((a, b) => b - a), "seasons come back newest-first");
});

test("MY2: ingestHistoricalSeason additively imports retired scorers, FK-safe, resolves per-season teams", async () => {
  const realFetch = globalThis.fetch;
  // Sleeper's player dump needs >=300 skill players to pass the sanity guard.
  const dump: Record<string, unknown> = {
    h1: { player_id: "h1", full_name: "Hist One", position: "RB" },
    h2: { player_id: "h2", full_name: "Hist Two", position: "WR" },
    p1: { player_id: "p1", full_name: "Alpha Back", position: "RB" },
  };
  for (let i = 0; i < 320; i++) dump[`f${i}`] = { player_id: `f${i}`, full_name: `Filler ${i}`, position: "RB" };

  // h1/h2 are retired scorers not in `players`; p1 is already active; ol99 is a
  // scorer absent from the dump; TEAM_DEN is a team row. Only h1/h2/p1 survive.
  const week1 = { h1: { rush_td: 3 }, h2: { rec_td: 2 }, p1: { rush_td: 1 }, ol99: { fum_rec_td: 1 }, TEAM_DEN: { rush_td: 9 } };
  const seasonTeams: Record<string, string> = { h1: "DEN", h2: "DEN", p1: "SF" };

  globalThis.fetch = async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/players/nfl")) return new Response(JSON.stringify(dump), { status: 200 });
    const statMatch = u.match(/\/stats\/nfl\/regular\/2088\/(\d+)$/);
    if (statMatch) {
      return new Response(JSON.stringify(Number(statMatch[1]) === 1 ? week1 : {}), { status: 200 });
    }
    if (u.includes("graphql")) {
      const body = String(init?.body ?? "");
      const rows = Object.entries(seasonTeams)
        .filter(([id]) => body.includes(id))
        .map(([player_id, team]) => ({ player_id, team }));
      return new Response(JSON.stringify({ data: { stats_for_players_in_week: rows } }), { status: 200 });
    }
    throw new Error(`unexpected fetch: ${u}`);
  };

  try {
    const res = await ingestHistoricalSeason(2088);
    assert.deepEqual(res, { players: 3, teams: 3 });
  } finally {
    globalThis.fetch = realFetch;
  }

  // Retired scorers were added inactive; the existing active player is untouched.
  const rows = await client.query<{ id: string; active: boolean }>(
    `select id, active from players where id in ('h1','h2','p1','ol99') order by id`,
  );
  assert.deepEqual(
    rows.rows.map((r) => `${r.id}:${r.active}`),
    ["h1:false", "h2:false", "p1:true"],
    "h1/h2 imported inactive; p1 left active (ON CONFLICT DO NOTHING); ol99 never imported",
  );

  // Stats for the season only include FK-valid players.
  const stats = await client.query<{ player_id: string }>(
    `select player_id from player_week_stats where season=2088 order by player_id`,
  );
  assert.deepEqual(stats.rows.map((r) => r.player_id), ["h1", "h2", "p1"], "ol99/TEAM_DEN dropped");

  const totals = await getFinalSeasonTotals(2088);
  assert.equal(totals.get("h1"), 3);
  assert.equal(totals.get("h2"), 2);

  const rosters = await getSeasonRosters(2088);
  assert.deepEqual((rosters.get("DEN") ?? []).map((p) => p.id).sort(), ["h1", "h2"]);
  assert.deepEqual((rosters.get("SF") ?? []).map((p) => p.id), ["p1"]);
});

test("MY3: generator leaderboard ranks by speed and is isolated per mode", async () => {
  await insertGeneratorScore({ name: "Slow", mode: "easy", durationMs: 30000 });
  await insertGeneratorScore({ name: "Fast", mode: "easy", durationMs: 12000 });
  await insertGeneratorScore({ name: "Mid", mode: "easy", durationMs: 20000 });
  await insertGeneratorScore({ name: "HardOnly", mode: "hard", durationMs: 5000 });

  const easy = await getGeneratorLeaderboard("easy");
  assert.deepEqual(
    easy.map((r) => r.name),
    ["Fast", "Mid", "Slow"],
    "fastest first, and the hard-mode run doesn't leak into easy",
  );

  const hard = await getGeneratorLeaderboard("hard");
  assert.deepEqual(hard.map((r) => r.name), ["HardOnly"]);

  // A 15s run would sit behind only the 12s run -> rank 2.
  assert.equal(await countFasterGeneratorScores("easy", 15000), 1, "one easy run is strictly faster than 15s");
  assert.equal(await countFasterGeneratorScores("easy", 10000), 0, "nothing faster than 10s -> would be #1");

  // Admins can drop a single run without touching the rest of the board.
  const mid = easy.find((r) => r.name === "Mid")!;
  await deleteGeneratorScore(mid.id);
  const afterDelete = await getGeneratorLeaderboard("easy");
  assert.deepEqual(
    afterDelete.map((r) => r.name),
    ["Fast", "Slow"],
    "only the targeted run is removed; the others remain",
  );
  assert.deepEqual((await getGeneratorLeaderboard("hard")).map((r) => r.name), ["HardOnly"], "other modes untouched");
});

test("RS1: refreshRoster is additive — signings/trades land, cut players keep their row, picks and play_team survive", async () => {
  const realFetch = globalThis.fetch;

  // p1 is picked by the E1 entrant, has 2025 stats, and PLAY1 froze his 2025
  // team as SF while trading him to KC for the live season. He's cut here.
  // p2 is traded. n1 is a brand-new signing. h1 is a retired historical scorer
  // (imported inactive by MY2) who must stay inactive and un-resurrected.
  const roster: Record<string, unknown> = {
    p2: { player_id: "p2", full_name: "Bravo Wide", position: "WR", team: "NYG", status: "Active" },
    n1: { player_id: "n1", full_name: "November Wide", position: "WR", team: "WAS", status: "Active" },
    // Not rostered: has no team, so must not enter the pickable pool.
    fa1: { player_id: "fa1", full_name: "Foxtrot Free", position: "RB", team: null, status: "Active" },
  };
  // fetchRoster refuses a payload under MIN_ROSTERED (400) so a truncated
  // Sleeper response can never mass-deactivate the pool.
  for (let i = 0; i < 420; i++) {
    roster[`r${i}`] = { player_id: `r${i}`, full_name: `Rostered ${i}`, position: "RB", team: "DAL", status: "Active" };
  }

  globalThis.fetch = async (url: RequestInfo | URL) => {
    const u = String(url);
    if (u.endsWith("/players/nfl")) return new Response(JSON.stringify(roster), { status: 200 });
    throw new Error(`unexpected fetch: ${u}`);
  };

  let result: Awaited<ReturnType<typeof refreshRoster>>;
  try {
    result = await refreshRoster();
  } finally {
    globalThis.fetch = realFetch;
  }

  assert.equal(result.rostered, 422, "fa1 (no team) is excluded from the rostered pool");
  assert.ok(result.added >= 1, "the new signing is added");
  assert.ok(result.deactivated >= 1, "players no longer rostered are flagged");
  const flagged = result.pickedDeactivated.map((p) => p.id);
  assert.ok(flagged.includes("p1"), "a deactivated player who's in a saved lineup is reported for review");
  assert.equal(
    flagged.filter((id) => id === "p1").length,
    1,
    "reported once however many entrants picked him",
  );
  assert.ok(!flagged.includes("n1"), "players still on a roster are not reported");

  const rows = await client.query<{ id: string; team: string | null; active: boolean; play_team: string | null }>(
    `select id, team, active, play_team from players where id in ('p1','p2','n1','h1','fa1') order by id`,
  );
  const byId = new Map(rows.rows.map((r) => [r.id, r]));

  // Nothing is ever deleted — the cut player keeps his row (picks FK into it).
  assert.ok(byId.has("p1"), "a cut player's row survives the refresh");
  assert.equal(byId.get("p1")!.active, false, "cut player drops out of the pickable pool");
  assert.equal(byId.get("p1")!.team, null, "cut player's live team is cleared (free agent)");
  assert.equal(byId.get("p1")!.play_team, "SF", "the frozen 2025 generator team is never touched");

  assert.equal(byId.get("p2")!.team, "NYG", "a trade updates the live team");
  assert.equal(byId.get("p2")!.active, true);
  assert.equal(byId.get("n1")!.team, "WAS", "a new signing becomes pickable");
  assert.equal(byId.get("h1")!.active, false, "historical-only scorers stay inactive");
  assert.ok(!byId.has("fa1"), "an unrostered free agent is never inserted");

  // The entrant's saved lineup is intact, cut player and all, and still scores.
  const entrant = (await getEntrantByEmail("a@x.com"))!;
  const lineup = await getLineup(entrant.id);
  assert.equal(lineup.length, 5, "all 5 picks still resolve after the roster churn");
  assert.ok(lineup.some((p) => p.playerId === "p1"), "the cut player is still in the saved lineup");

  // Only rostered players are offered for new picks.
  const pickable = await listPickablePlayers();
  const pickableIds = new Set(pickable.map((p) => p.id));
  assert.ok(pickableIds.has("n1"), "new signing is offerable");
  assert.ok(!pickableIds.has("p1"), "cut player is not offerable");
  assert.ok(!pickableIds.has("h1"), "historical-only player is not offerable");

  // Re-running with the same roster changes nothing.
  globalThis.fetch = async (url: RequestInfo | URL) => {
    if (String(url).endsWith("/players/nfl")) return new Response(JSON.stringify(roster), { status: 200 });
    throw new Error("unexpected fetch");
  };
  try {
    const again = await refreshRoster();
    assert.deepEqual(
      { added: again.added, deactivated: again.deactivated, picked: again.pickedDeactivated.length },
      { added: 0, deactivated: 0, picked: 0 },
      "refreshRoster is idempotent",
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("RS2: a partial Sleeper payload is refused rather than emptying the pool", async () => {
  const realFetch = globalThis.fetch;
  const activeBefore = await client.query<{ n: number }>(
    `select count(*)::int as n from players where active = true`,
  );

  globalThis.fetch = async (url: RequestInfo | URL) => {
    if (String(url).endsWith("/players/nfl")) {
      // Well-formed, but far too small to be a real league-wide roster.
      return new Response(JSON.stringify({ x1: { player_id: "x1", full_name: "Solo Guy", position: "RB", team: "SF", status: "Active" } }), { status: 200 });
    }
    throw new Error("unexpected fetch");
  };

  try {
    await assert.rejects(() => refreshRoster(), /looks partial/, "a truncated roster aborts");
  } finally {
    globalThis.fetch = realFetch;
  }

  const activeAfter = await client.query<{ n: number }>(
    `select count(*)::int as n from players where active = true`,
  );
  assert.equal(activeAfter.rows[0].n, activeBefore.rows[0].n, "nothing was deactivated by the failed refresh");
});

test("PS1: player search lists who picked each player, confirmed lineups only, most-picked first", async () => {
  const bo = await upsertEntrantProfile({ email: "bo@x.com", displayName: "Bo", tagConsent: false, donationConfirmed: false, ageConfirmed: true });
  await replacePicks(bo.id, ["p1", "p2", "p3", "p4", "p5"]);
  // A profile with picks but no confirmation (submitted_at null) must not show.
  const ghost = await upsertEntrantProfile({ email: "ghost@x.com", displayName: "Ghost", tagConsent: false, donationConfirmed: false, ageConfirmed: true });
  await client.exec(`insert into picks (id, entrant_id, player_id, slot) values ('ghost-pick', '${ghost.id}', 'p1', 1)`);

  const picked = await listPickedPlayers();
  const p1 = picked.find((p) => p.id === "p1");
  const names = p1?.pickers.map((e) => e.displayName) ?? [];
  assert.ok(names.includes("Al") && names.includes("Bo"), "both confirmed entrants listed");
  assert.ok(!names.includes("Ghost"), "unconfirmed entrant excluded");
  assert.equal(p1?.seasonTotal, 6, "carries the live-season TD total");
  assert.equal(p1?.searchName, "alpha back");

  for (let i = 1; i < picked.length; i++) {
    assert.ok(picked[i - 1].pickers.length >= picked[i].pickers.length, "most-picked first");
  }
});

test("LV1: job lease is claimed once per interval, then reclaimable", async () => {
  const t0 = new Date("2026-10-04T17:00:00Z");
  const ttl = 9 * 60 * 1000;
  assert.equal(await claimJobLease("lv-test", ttl, t0), true, "first claim wins");
  assert.equal(await claimJobLease("lv-test", ttl, new Date(t0.getTime() + 60_000)), false, "held within the interval");
  assert.equal(await claimJobLease("lv-test", ttl, new Date(t0.getTime() + ttl + 1)), true, "reclaimable once it lapses");
  assert.equal(await claimJobLease("other-job", ttl, t0), true, "leases are per name");
});

test("LV2: refreshLiveWeek ingests only Sleeper's current week and recomputes the board", async () => {
  const realFetch = globalThis.fetch;
  const requested: string[] = [];
  const stub = (state: object) => {
    globalThis.fetch = async (url: RequestInfo | URL) => {
      const u = String(url);
      requested.push(u);
      if (u.endsWith("/state/nfl")) return new Response(JSON.stringify(state), { status: 200 });
      if (u.endsWith("/stats/nfl/regular/2026/7")) return new Response(JSON.stringify({ p5: { rush_td: 2 } }), { status: 200 });
      throw new Error(`unexpected fetch ${u}`);
    };
  };
  try {
    stub({ season: "2026", season_type: "regular", week: 7 });
    assert.equal(await refreshLiveWeek(2026), 7);
    assert.deepEqual(
      requested.map((u) => u.replace("https://api.sleeper.app/v1", "")),
      ["/state/nfl", "/stats/nfl/regular/2026/7"],
      "one state lookup + one week, not the full 18-week sweep",
    );
    const res = await client.query<{ rush_td: number }>(
      `select rush_td from player_week_stats where player_id='p5' and season=2026 and week=7`,
    );
    assert.equal(res.rows[0]?.rush_td, 2);
    const bo = await getEntrantByEmail("bo@x.com");
    const row = (await getScoreboard()).find((r) => r.entrantId === bo!.id);
    assert.ok(row, "leaderboard recomputed to include the new stat");

    requested.length = 0;
    stub({ season: "2026", season_type: "post", week: 1 });
    assert.equal(await refreshLiveWeek(2026), null, "no-op outside the regular season");
    assert.equal(requested.length, 1, "no stats fetched");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("EN2: early sign-up is one per email+season, and the tie-break clock moves only when the players change", async () => {
  const signUp = (displayName: string) =>
    upsertEarlyEntry({ season: 2027, email: " Early@X.com ", displayName, ageConfirmed: true });
  const pick = (...ids: string[]) => ids.map((playerId) => ({ playerId, team: "SF" }));
  const get = async () => (await getEarlyEntry(2027, "early@x.com"))!;

  await signUp("Early");
  assert.equal((await get()).picksChangedAt, null, "no clock until something is picked");

  await saveEarlyPicks(await get(), pick("p1", "p2"));
  assert.deepEqual(await getEarlyEntryStats(2027), { signedUp: 1, complete: 0 }, "partial team saves");

  await saveEarlyPicks(await get(), pick("p1", "p2", "p3", "p4", "p5"));
  const first = (await get()).picksChangedAt!;
  await new Promise((r) => setTimeout(r, 5));

  await saveEarlyPicks(await get(), pick("p5", "p4", "p3", "p2", "p1"));
  await signUp("Renamed");
  const same = await get();
  assert.equal(same.picksChangedAt!.getTime(), first.getTime(), "reorder/rename keeps your place");
  assert.equal(same.displayName, "Renamed");
  assert.equal(same.picks.length, 5, "updating details leaves picks alone");

  await saveEarlyPicks(same, pick("p6", "p4", "p3", "p2", "p1"));
  assert.ok((await get()).picksChangedAt! > first, "swapping a player restarts the clock");
  assert.deepEqual(await getEarlyEntryStats(2027), { signedUp: 1, complete: 1 });
});

test("EN3: early teams never leak into the live game", async () => {
  const before = await getAdminStats();
  const entered = (await getEnteredEntrants()).length;
  const scored = await computeLeaderboard(2026);
  await upsertEarlyEntry({ season: 2027, email: "only2027@x.com", displayName: "Next", ageConfirmed: true });
  await saveEarlyPicks(
    (await getEarlyEntry(2027, "only2027@x.com"))!,
    ["p1", "p2", "p3", "p4", "p5"].map((playerId) => ({ playerId, team: null })),
  );
  assert.deepEqual(await getAdminStats(), before);
  assert.equal((await getEnteredEntrants()).length, entered);
  assert.equal(await computeLeaderboard(2026), scored);
  assert.equal(await getEntrantByEmail("only2027@x.com"), null);

  await deleteEarlyEntry(2027, "only2027@x.com");
  assert.equal(await getEarlyEntry(2027, "only2027@x.com"), null, "people can remove themselves");
});
