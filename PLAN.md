# Touchdown Blackjack — Build Plan

## Context
We're building a season-long fantasy-style charity game from scratch. Players each pick
**5 NFL players** and try to make their combined **non-passing touchdowns (rushing,
receiving, return + recovery)** across the **2026 regular season (weeks 1–18)** land on
**exactly 21** — blackjack with TDs. The app is the source of truth for
entries, scores itself off live NFL stats, and shows an always-on public scoreboard. The
outcome is a polished, mobile-first web app that comfortably handles ~1,000 users, plus a
fun single-player **"21 Generator"** practice mode using completed 2025 stats.

## Locked decisions
| Area | Decision |
|---|---|
| Entries | In-app; app is source of truth. **One lineup per email per season.** |
| Auth | **Google OAuth only** (Auth.js / NextAuth v5). Magic-link by email was dropped — no transactional email sender is configured for sign-in. |
| Database | **Vercel Postgres (Neon)** via the serverless HTTP driver. |
| Stats source | **Sleeper API** (free, no key) primary; ESPN fallback. |
| Player picker | **Typeahead from a prebuilt player list — no fuzzy matching.** Picks stored as exact `player_id`. |
| Lock & reveal | **Single deadline at Week 1 kickoff.** Editable until then, frozen + publicly revealed after. Timing is automatic (Session 15). |
| Win condition | **Exactly 21 wins.** Among valid lineups, only those totalling exactly 21 win; ties → earliest submission (from 2027: earliest *last change*, Session 15). If nobody hits 21, prizes are **raffled** and the board falls back to closest-to-21 ordering for display only. |
| Donations | **Optional, never enforced.** JustGiving CTA + a self-attested "I've donated" tracking checkbox; donating **never** gates entry, validity, or prizes. Rules state this plainly (free-draw posture — see Legal posture). |
| Age | **18+ only.** Entry requires a self-attested "I'm 18 or over" checkbox (`entrants.age_confirmed`), enforced server-side in `saveProfile`. |
| Legal posture | Run as a **free-to-enter charity prize draw**: no payment is required to enter or win, so it stays outside UK lottery licensing. Branded **"Touchdown Blackjack"** (not "NFL …") with an NFL non-affiliation disclaimer; "NFL" kept only as a factual/nominative reference. Domain/X handle/JustGiving slug are real-world assets to re-point separately. |
| Feedback | In-app form → stored + emailed digest + admin aggregation view; fixes shipped in a later Claude session. |
| Design | Built here as a self-contained, extractable layer. Extraction to its own public repo = v2. |

## Scoring engine (precise spec)
- **Unit:** a player's non-passing TDs = `rush_td + rec_td + st_td + fum_rec_td` from Sleeper (rushing, receiving, kick/punt-return, fumble-recovery), summed over weeks 1–18 of the 2026 regular season. (QB rushing TDs count; Sleeper's `kr_td`/`pr_td` are team-level aggregates and are unused; team defensive/D-ST TDs never count.)
- **Lineup:** exactly **5 distinct** players. Same player may appear across *different* entrants (not a draft).
- **Total:** sum of all 5 players' non-passing TDs.
- **Eligibility/validity:** a lineup is **VALID** only if **each of the 5 players scores ≥1 non-passing TD** by end of Week 18; otherwise **INVALID** (cannot win), even if the total is good.
- **States:** `invalid` (any player on 0) → `short` (<21) → `blackjack` (=21) → `bust` (>21).
- **Winner:** among VALID lineups, only those with **exactly 21** (blackjack) win. **Tie → earliest `submitted_at`.**
- **Edge — nobody hits 21:** prizes are **raffled** (a real-world action, not computed). The leaderboard still orders entrants by closeness to 21 (valid non-bust highest first; if all valid lineups bust, lowest bust first; tie → earliest submission) for display only — no one is a "winner".

## Architecture & stack
- **Next.js (App Router) on Vercel.** Server Components for read paths, Route Handlers for mutations.
- **Neon Postgres** via **`@neondatabase/serverless`** (HTTP) so serverless functions never exhaust connections.
- **Resend** for transactional email (magic links + feedback digests).
- **Vercel Cron** for roster refresh + stats refresh + leaderboard precompute. Staying on the **Hobby plan** (free) means cron is limited to **once per day**; Session 4 adds an admin "refresh now" button hitting the same route on demand for same-day freshness during game weeks.
- **Tailwind v4 + design tokens**, Manrope, dark violet theme.

### Scalability for ~1,000 users
- Writes are trivial: 1,000 entrants × 5 picks = 5,000 rows.
- **Reads are the hot path.** The scoreboard is **precomputed** by the cron job into a `leaderboard` table and served **cached** (ISR/edge), so concurrent viewers hit cache, not the DB.
- **Player list** is one cached fetch (`/api/players`, ~100KB, revalidated every 15 min; static `players.json` as fallback) → typeahead filters **client-side**, zero per-keystroke server calls.
- **Rate-limit** magic-link + feedback endpoints (public surface).
- Hobby/low tiers (Vercel, Neon, Resend) cover 1,000 users.

## Data model
- **entrants** — `id`, `email` (unique), `display_name`, `social_handle`, `tag_consent` (bool), `sleeper_handle?`, `submitted_at` (set when 5 picks confirmed), `created_at`. (One row = one account = one lineup.)
- **picks** — `id`, `entrant_id` FK, `player_id`, `slot` (1–5); `unique(entrant_id, player_id)`.
- **players** (reference) — `id` (Sleeper id, PK), `full_name`, `team`, `position`, `active`, `search_name`.
- **player_week_stats** (cache) — `player_id`, `season`, `week`, `rush_td`, `rec_td`, `return_td`, `recovery_td`, `updated_at`; PK `(player_id, season, week)`.
- **leaderboard** (precomputed) — `entrant_id`, `total_td`, `state`, `valid`, `rank`, `computed_at`.
- **feedback** — `id`, `entrant_id?`, `email?`, `message`, `context` (page/url), `status` (new/triaged/done), `created_at`.
- **Auth tables** — provided by Auth.js Neon adapter.

## Player picker (typeahead, no fuzzy matching)
- The pool is the `players` table, kept current by the **nightly roster refresh** (`refreshRoster`, see Session 12): active QB/RB/WR/TE on an NFL roster.
- The picker reads it from **`/api/players`** (DB-backed, 15-min cache) so signings/trades reach users without a redeploy; `public/players.json` is the build-time fallback snapshot, regenerated by `npm run import:players`.
- Client component filters that list **by name prefix/substring as you type**; selection stores the exact `player_id`. No matching heuristics anywhere.
- **Roster churn never destroys data.** Players are only ever upserted or flagged `active = false` — never deleted — so an already-saved lineup keeps resolving (and keeps scoring) even if one of its players is cut.

## Feedback system
- In-app feedback form → `feedback` table + emailed to the owner.
- **Admin aggregation view** (owner only) lists/filters all feedback with status.
- Loop: owner brings the aggregated list to a Claude session; fixes ship as commits. (Automated triage→PR is v2.)

## 21 Generator (2025) — nice-to-have
- Standalone mode at `/play`, sharing the design system + scoring concept, using **final 2025 non-passing TD totals** (deterministic).
- Flow: generate **5 random teams** → pick **one player per team** → totals **hidden until a final reveal** vs 21.
- Stateless v1 (no accounts); replayable.

## Build sessions (one at a time, check in between)
- **Session 0 — Design system.** ✅ Tokens, Tailwind preset, core components, `DESIGN.md`, `AGENTS.md`. *Accept:* styled gallery at `/design`.
- **Session 1 — Scaffold + data layer.** ✅ Drizzle schema/migrations (`lib/db/`), Sleeper player import → `players.json` + seed SQL. **Live Neon DB connected, migrated, and seeded (948 players confirmed in `players` table).**
- **Session 2 — Stats ingestion + scoring.** ✅ Scoring engine (`lib/scoring/score.ts`, 11 unit tests), Sleeper weekly TD ingestion (`lib/sleeper.ts`), shared job logic (`lib/jobs/refresh.ts`) called by both CLI scripts and the cron route (`app/api/cron/refresh-stats`), `vercel.json` schedule (daily, Hobby-plan compatible).
- **Session 3 — Public scoreboard.** ✅ `/scoreboard` reads the precomputed `leaderboard` table (ISR, `revalidate = 60`); pre-lock it only shows "Entered" status, post-lock (`lib/lock.ts`, `LOCK_AT` env) it reveals totals/state/rank and links to per-entrant lineups (`/entrants/[id]`). Player detail (`/players/[id]`: weekly TD log + season total + "picked by" once locked) and team pages (`/teams`, `/teams/[team]`).
- **Session 4 — Auth + entries + admin.** ✅ Google OAuth login via Auth.js v5 (Google provider, JWT sessions, `@auth/drizzle-adapter`); `/entry` creates/edits the entrant profile (incl. a self-attested donation checkbox) and a 5-player typeahead lineup (no fuzzy matching, client-filtered against `players.json`) until lock, then shows a read-only final lineup; `/admin` (env allowlist via `lib/admin.ts`) shows entrant/submission counts, a "refresh now" button that runs the same ingest+leaderboard job as the cron route on demand, and a danger-zone reset for clearing test entrants/picks before launch.
- **Session 5 — Feedback + polish + deploy.** ✅ `/feedback` form (stored in `feedback` table + emailed digest via Resend if `FEEDBACK_NOTIFY_EMAIL` is set) with a per-browser cooldown via a signed-free timestamp cookie; `/admin` gained a feedback list with inline status updates (new/triaged/done); `/privacy` note; JustGiving CTA moved to `JUSTGIVING_URL` env (footer link, hidden when unset). Deploy to Vercel still pending — needs real `DATABASE_URL`/Resend/Auth secrets in the Vercel project before going live.
- **Session 6 (nice-to-have) — 21 Generator 2025.** ✅ `/play` (always dynamic, replayable, no accounts) rolls 5 random teams server-side, lets you pick one player per team with totals hidden, then a `revealPlayLineup` action scores the pick against **final 2025** non-passing TDs (reuses `scoreLineup`/`playerWeekStats` with a fixed `PLAY_SEASON = 2025`, separate from the live `NFL_SEASON`). Run `npm run stats:ingest -- --season=2025` once to backfill those final totals. Fixed a latent bug while wiring this up: `seasonTotalsByPlayer`/`computeLeaderboard`/`getPlayer` previously summed `playerWeekStats` across **all** seasons — harmless with only one season's data, but would have double-counted 2025+2026 once both lived in the same table. All three now filter by season explicitly.
- **Session 7 (bugfix) — 21 Generator team mislabel.** ✅ `/play` grouped and labelled players by the live `players.team` column — the same column the live 2026 game re-imports on every roster refresh. Any player traded since the last import showed up under their *new* team while still scoring their *old* team's frozen 2025 production (spin a team, get a player who, by then, actually played that 2025 production elsewhere). Fixed by adding `players.playTeam` (frozen, never touched by `import:players`), a migration (`drizzle/0005_fearless_bushwacker.sql`), and a one-time data backfill shipped as migration `drizzle/0006_backfill_play_team.sql` (`UPDATE players SET play_team = team WHERE play_team IS NULL`). `/play`'s grouping/listing/reveal now all read `playTeam ?? team`. The build script (`npm run build` → `tsx lib/db/migrate.ts && next build`) now applies pending migrations automatically on every Vercel deploy, so this and future migrations need no manual admin step. Regression test: `lib/db/integration.test.ts` "PLAY1".
- **Session 8 (bugfix) — 21 Generator showed 2026 teams, not 2025.** ✅ Session 7's `play_team` was the right column but the wrong *source*: its backfill copied `players.team`, which `import:players` had populated from Sleeper's **live** roster during the 2026 offseason. So the "frozen" team was already a 2026 free-agency/trade roster — 160 of 674 players who scored in 2025 were mislabeled (e.g. Kenneth Walker shown on KC, a team he never played for in 2025). Fixed by resolving each player's real 2025 team from Sleeper's **per-week** stats (the REST stats endpoint strips team, so this uses the GraphQL `stats_for_players_in_week` endpoint; for a mid-season trade the team with the most weeks wins, ties broken by the later week — see `lib/sleeper.ts#fetchSeasonTeams`). `backfillPlayTeam` now resolves+overwrites from that source; the corrected mapping ships as data migration `drizzle/0009_fix_play_team_2025.sql` so it auto-applies on deploy. The live 2026 `players.team` column is untouched, so the main game is unaffected.
- **Session 9 (feature) — multi-year 21 Generator.** ✅ `/play` can now play any completed season, not just 2025 — pick a year, spin, pick, with an easy/hard toggle and two respin tokens (↻ team = new team same season, ↻ year = a random different season) plus a running total in easy mode. A player's team varies by year, so the single frozen `players.playTeam` can't label historical rosters; added `player_season_team (player_id, season, team)` (migration `drizzle/0010_even_black_bird.sql`, which also seeds 2025 from `play_team` so `/play` reads teams uniformly). Historical seasons are backfilled by `npm run history:ingest` (`scripts/ingest-history.ts` → `ingestHistoricalSeason`): import that year's scorers into `players` (`active:false`, `ON CONFLICT DO NOTHING` so the live pool is untouched — needed because `ingestWeek` drops any player not already present), ingest their weekly non-passing TDs, then resolve their per-season teams (`fetchSeasonTeams`). Entirely **additive** — the live 2026 game and the 2025 generator are never touched — and the season selector only offers seasons that already have data (`listPlaySeasons`), so shipping the code is inert until each backfill runs. `PLAY_SEASON_MIN = 2016` bounds the range. Regression tests: `lib/db/integration.test.ts` "MY1"/"MY2".
- **Session 10 (feature/UX) — generator polish + hall of fame.** ✅ 21 Generator now defaults to **easy**, the 5th pick **auto-reveals** (no separate Reveal button), and the running total was removed. Exactly-21 runs can be added to a **speed leaderboard** (`generator_scores` table, migration `0011`; ranked by `durationMs`, separate easy/hard boards at `/play/leaderboard`) — client-timed and honour-system, bounded server-side (`submitGeneratorScore`). Two respin tokens (team + year) remain, gated to easy mode. Admins can **load past seasons from `/admin`** (`ingestPastSeason` → `ingestHistoricalSeason` with a reduced team-week set to fit the 60s budget; idempotent, one season per click) so the multi-year data can be backfilled without local DB access. Home page hides the marketing cards (example lineup + how-it-works) for signed-in users. Feedback email already flows through `sendFeedbackDigest` on submit — it just needs `AUTH_RESEND_KEY` + `FEEDBACK_NOTIFY_EMAIL` set. Regression test: "MY3".
- **Session 11 (UX/infra) — generator spin rework + Gmail email + scoreboard freshness.** ✅ 21 Generator now spins a random **team _and_ year** per slot (no season selector); easy mode gives one **team respin** (year locked) and one **year respin** (team locked, same franchise in a different loaded year) — see `app/play/roll.ts` `buildRandomBoard`/`buildTeamSlot`/`buildYearSlot`. Picking a player **auto-spins** the next slot (or reveals on the fifth), and run time is shown to the millisecond from the first spin. Feedback/cron emails now prefer **Gmail** (nodemailer + an App Password: `GMAIL_USER`/`GMAIL_APP_PASSWORD`) with Resend as a fallback (`lib/email.ts#sendMail`; nodemailer in `serverExternalPackages`). The scoreboard shows **stats last refreshed** in UK time (`getStatsRefreshedAt` → `max(leaderboard.computedAt)`, formatted `Europe/London`).

- **Session 12 (bugfix/infra) — rosters go stale.** ✅ The player pool was a one-off offseason import: `players.json` + the `players` table were written once by `npm run import:players` and nothing ever refreshed them, so every signing, trade and cutdown since was invisible (Stefon Diggs, Keenan Allen, Najee Harris and ~24 others simply weren't pickable), while ~237 players cut at the 53-man deadline still were. The daily cron only ingested **stats**, never the roster. Fixed on three fronts, all **additive — no row is ever deleted**, so `picks`, `player_week_stats`, `play_team` and `player_season_team` are untouched:
  - `lib/jobs/refresh.ts#refreshRoster` upserts today's rostered QB/RB/WR/TE (`lib/sleeper.ts#fetchRoster`) and flags anyone no longer rostered `active = false` with a null team. It deliberately omits `play_team` from the upsert so the frozen 2025 generator label survives (Sessions 7/8). A `MIN_ROSTERED = 400` guard in `fetchRoster` means a truncated Sleeper payload aborts rather than emptying the pool.
  - Wired into the **daily cron** (`/api/cron/refresh-stats`) ahead of the stats ingest, non-fatally: a Sleeper roster hiccup alerts but still lets scoring run. Also on demand via `/admin` → "Refresh rosters now", or `npm run roster:refresh`.
  - The picker now fetches **`/api/players`** (DB-backed, `active` only, 15-min cache) instead of the build-time `public/players.json`, which stays as the offline fallback — otherwise a nightly DB refresh would still never reach a browser without a redeploy. `scripts/import-players.ts` **merges** into that snapshot rather than rewriting it (a player who drops off a roster is retained with `active: false`), and `/entry` now resolves the entrant's saved picks **server-side** so a cut player can't silently vanish from their lineup editor (closes the QA E8 WARN). Regression tests: `lib/db/integration.test.ts` "RS1"/"RS2".

- **Session 13 (bugfix) — two-way players and fullbacks fell out of the pool.** ✅ Eligibility keyed off Sleeper's single *primary* `position`, which isn't always where a player scores from: Sleeper reclassified **Travis Hunter** as `DB` (`fantasy_positions: ["DB", "WR"]`, WR depth-chart slot), so the nightly refresh deactivated him and nulled his team — an entrant with him in a saved lineup saw their pick listed as a free agent. Fullbacks (`position: "FB"`, `fantasy_positions: ["RB"]`) had never been pickable for the same reason, despite being goal-line threats. `lib/sleeper.ts#eligiblePosition` now falls back to the first eligible `fantasy_positions` entry and stores *that* as the player's position, so anyone Sleeper considers a fantasy QB/RB/WR/TE is pickable: +11 players (Hunter, Juszczyk, Ricard, Ingold, Luepke and other FBs). No existing row changes position, and nothing was ever lost — deactivation only clears `active`/`team`, so Hunter's row, picks and stats survived throughout and his TDs would have scored regardless (`ingestWeek` keys off the row existing, not `active`). To catch the next reclassification early, `refreshRoster` now returns **`pickedDeactivated`** — deactivated players who are in somebody's saved lineup — logged by the cron and shown on the `/admin` refresh button. Regression tests: `lib/sleeper.test.ts` "SL1"/"SL2", plus "RS1".

- **Session 14 (feature) — RedZone auto-refresh + player search.** ✅ Two additions, no change to scoring.
  - **RedZone auto-refresh.** Hobby cron is daily-only, so on Sunday afternoons (12:55–20:30 **US Eastern**, `lib/redzone.ts#isRedZoneWindow` — Eastern, not UK, so it survives the two weekends the clocks disagree) an open scoreboard (`app/scoreboard/LiveRefresh.tsx`) POSTs `/api/live-refresh` every 10 minutes and re-reads the page every 2. The route only works after lock and inside the window, and throttles across all viewers with an atomic lease (`job_leases` table, migration `0012`; `queries.ts#claimJobLease`), so at most one Sleeper pull happens per interval however many people are watching. Each pull re-ingests just the **current week** (Sleeper `/state/nfl` → `refreshLiveWeek`) then recomputes the leaderboard and revalidates the scoreboard/player/entrant pages; the daily cron still does the full 18-week sweep for stat corrections. Hidden tabs and the rest of the week cost nothing. Tests: `lib/redzone.test.ts` "RZ1–3", integration "LV1"/"LV2".
  - **Player search ("who picked who?").** `/players` (nav link + scoreboard link) lists every player in a confirmed lineup with the entrants who picked them (`queries.ts#listPickedPlayers`), filtered client-side by the same `searchName` substring match as the entry typeahead; empty search shows the most-picked. Hidden until lock, like every other reveal. Test: integration "PS1".

- **Session 15 (feature) — next-season sign-up and automatic rollover.** ✅ People can sign up for 2027 and start a team while 2026 is still being played, so this year's audience isn't lost; and the switch to 2027 needs nobody to do anything. **On-site only by decision: no emails, no push notifications.**
  - **Seasons are derived, not configured** (`lib/season.ts`). A season is *live* from its Week 1 kickoff until the next one's; the one after is *next*. Kickoffs live in `season_schedule`, filled by the daily cron from ESPN (`refreshNextKickoff`) once the NFL publishes in May; until then an estimate is used (8pm ET on the Wednesday after Labor Day), and the cron emails admins if it's still an estimate two weeks out. `NFL_SEASON` and `LOCK_AT` are no longer read. The rollover is only a date passing, so there's no job to fail on the night.
  - **All seasons share `entrants`** via a `season` column (unique per season + email; migration `0013`). Any query not by entrant id must filter on it: next-season rows are private drafts until kickoff. Live-season lineups are always locked, so the old pre-lock `/entry` editor is gone.
  - **`/[year]`** is sign-up for the next season, redirects to `/scoreboard` once live, then shows that season's final results, so links posted on X never go stale. Sign-ups open 1 December. Anyone who played the live season signs up with one tap (`JoinButton`); only new players fill in the form. `NextSeasonCard` promotes it on the home page, scoreboard and `/entry`; each page has a share image.
  - **Tie-break from 2027:** last time the *set* of players changed (`saveTeam`), not first submission. Complete teams are in automatically; partial ones aren't.
  - **Player pool:** everyone on a team is now pickable whatever their Sleeper status ("Inactive" was hiding injured starters like Jalen Hurts), and out-of-contract players (`players.free_agent`: active, with news in the past year) are pickable behind an "Include free agents" tick box. Each pick keeps the team it was saved with, so the editor can flag moves (`lib/early.ts`).
  - **Preview builds no longer run migrations** (`lib/db/migrate.ts`): previews share the live database, so an unmerged branch could change it. The trade-off is that a preview of a branch with a new migration can't load pages that need it until it's merged.
  - **Still manual each year:** the JustGiving link (`JUSTGIVING_URL`, plus the hardcoded one in `/rules`).
  - Tests: `lib/season.test.ts` "SS1–3", `lib/early.test.ts` "EN1", integration "E1/E4", "RS1", "SN1", "SN2" (full rollover).

## Verification
- **Per session:** acceptance criteria above; scoring engine unit-tested against fixtures; typeahead exercised on mobile viewport.
- **End-to-end (after Session 5):** sign in via magic link → submit 5 distinct players via typeahead → confirm lock → cron ingests stats → scoreboard shows correct totals/state/rank → submit feedback → confirm email + admin view. Deploy to Vercel and smoke-test.

## Out of scope / v2
- Extracting the design system to its own public GitHub repo.
- Donation **enforcement** and any in-app payments.
- Automated feedback → draft-PR pipeline.
- Playoffs, push notifications, OG share images, native apps.

## Open assumptions
- Player pool = active **QB/RB/WR/TE**, judged by Sleeper's `fantasy_positions` when its primary `position` says otherwise (two-way players, fullbacks) — see Session 13.
- Non-passing TD = rushing + receiving + return + recovery (Sleeper `rush_td + rec_td + st_td + fum_rec_td`).
- "Each of 5 players ≥1 non-passing TD or invalid" stays a rule.
- Win condition = **exactly 21**; if nobody hits 21, prizes are raffled (board still shows closest-to-21 ordering).
- 21 Generator is stateless + replayable.
- Auth via **Auth.js (NextAuth v5)** + **Google OAuth**.
