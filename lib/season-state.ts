import { cache } from "react";
import { db } from "./db/client";
import { seasonSchedule } from "./db/schema";
import { seasonStateAt, type SeasonState } from "./season";

/** Today's season state, from the stored kickoffs. Deduped per request. */
export const getSeasonState = cache(async (): Promise<SeasonState> => {
  const rows = await db().select().from(seasonSchedule);
  return seasonStateAt(new Date(), new Map(rows.map((r) => [r.season, r.kickoffAt])));
});

export async function liveSeason(): Promise<number> {
  return (await getSeasonState()).live;
}
