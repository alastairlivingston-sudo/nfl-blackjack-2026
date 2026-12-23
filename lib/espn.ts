/**
 * First kickoff of a season's Week 1, or null if ESPN hasn't got the schedule
 * yet (the NFL publishes it in mid-May). This decides when lineups lock, so
 * anything that isn't plainly that season's opener is treated as "not yet".
 */
export async function fetchWeekOneKickoff(season: number): Promise<Date | null> {
  const res = await fetch(
    `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=${season}&seasontype=2&week=1`,
    { signal: AbortSignal.timeout(10_000) },
  );
  if (!res.ok) throw new Error(`ESPN schedule request failed for ${season}: ${res.status}`);
  const body: {
    events?: { date?: string; season?: { year?: number; type?: number }; week?: { number?: number } }[];
  } = await res.json();

  const times = (body.events ?? [])
    .filter((e) => e.season?.year === season && e.season.type === 2 && e.week?.number === 1)
    .map((e) => Date.parse(e.date ?? ""))
    .filter((t) => t >= Date.UTC(season, 8, 1) && t < Date.UTC(season, 9, 1));
  return times.length > 0 ? new Date(Math.min(...times)) : null;
}
