"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { deleteEntrant, getEntrantByEmail, getPlayersByIds, saveTeam, upsertEntrantProfile } from "@/lib/db/queries";
import { getSeasonState } from "@/lib/season-state";
import type { ActionState } from "../entry/actions";

/**
 * Every action takes the season its page was rendered for and re-checks it's
 * still the open one. Without that, a tab left open over kickoff would save
 * into the *following* season, and look like it had worked.
 */
async function authorise(season: number): Promise<{ email: string } | { error: string }> {
  const state = await getSeasonState();
  if (season !== state.next) return { error: `${season} has kicked off, so teams are locked.` };
  if (!state.signUpOpen) return { error: `${season} sign-ups aren't open yet.` };
  const email = (await auth())?.user?.email;
  return email ? { email } : { error: "You've been signed out. Refresh the page and sign in again." };
}

/** One-tap sign-up: copies the details from this year's entry. */
export async function joinNextSeason(season: number): Promise<ActionState> {
  const who = await authorise(season);
  if ("error" in who) return who;
  // Already in (e.g. from another tab): don't overwrite details edited since.
  if (!(await getEntrantByEmail(who.email, season))) {
    const previous = await getEntrantByEmail(who.email, season - 1);
    if (!previous?.ageConfirmed) return { error: "We couldn't find your details. Refresh the page and try again." };
    await upsertEntrantProfile({
      season,
      email: who.email,
      displayName: previous.displayName,
      socialHandle: previous.socialHandle,
      tagConsent: previous.tagConsent,
      ageConfirmed: true,
    });
  }
  revalidatePath(`/${season}`);
  return {};
}

export async function saveNextProfile(season: number, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const who = await authorise(season);
  if ("error" in who) return who;

  const displayName = String(formData.get("displayName") ?? "").trim();
  if (!displayName) return { error: "Display name is required." };
  if (displayName.length > 60) return { error: "Display name is too long." };
  const socialHandle = String(formData.get("socialHandle") ?? "").trim() || null;
  if (socialHandle && socialHandle.length > 60) return { error: "Social handle is too long." };
  if (formData.get("ageConfirmed") !== "on") {
    return { error: "You must confirm you're 18 or over to enter." };
  }

  await upsertEntrantProfile({
    season,
    email: who.email,
    displayName,
    socialHandle,
    tagConsent: formData.get("tagConsent") === "on",
    ageConfirmed: true,
  });
  revalidatePath(`/${season}`);
  return {};
}

export async function saveNextTeam(season: number, playerIds: string[]): Promise<ActionState> {
  const who = await authorise(season);
  if ("error" in who) return who;
  const entrant = await getEntrantByEmail(who.email, season);
  if (!entrant) return { error: "Sign up first, then pick your team." };

  if (!Array.isArray(playerIds) || playerIds.length > 5 || new Set(playerIds).size !== playerIds.length) {
    return { error: "Pick up to 5 distinct players." };
  }
  const found = new Map((await getPlayersByIds(playerIds)).map((p) => [p.id, p]));
  if (found.size !== playerIds.length) return { error: "One or more players are invalid." };

  await saveTeam(entrant.id, playerIds.map((playerId) => ({ playerId, team: found.get(playerId)!.team })));
  revalidatePath(`/${season}`);
  return {};
}

export async function removeNextEntry(season: number): Promise<ActionState> {
  const who = await authorise(season);
  if ("error" in who) return who;
  await deleteEntrant(season, who.email);
  revalidatePath(`/${season}`);
  return {};
}
