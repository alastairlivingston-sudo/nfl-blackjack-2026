"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import {
  deleteEarlyEntry,
  getEarlyEntry,
  getPlayersByIds,
  saveEarlyPicks,
  upsertEarlyEntry,
} from "@/lib/db/queries";
import { isLocked } from "@/lib/lock";
import { NEXT_SEASON } from "@/lib/season";
import type { ActionState } from "../entry/actions";

const NOT_OPEN = `${NEXT_SEASON} early sign-ups aren't open right now.`;
const SIGNED_OUT = "You've been signed out. Refresh the page and sign in again.";

async function sessionEmail(): Promise<string | null> {
  return (await auth())?.user?.email ?? null;
}

export async function saveEarlyProfile(_prev: ActionState, formData: FormData): Promise<ActionState> {
  if (!isLocked()) return { error: NOT_OPEN };
  const email = await sessionEmail();
  if (!email) return { error: SIGNED_OUT };

  const displayName = String(formData.get("displayName") ?? "").trim();
  if (!displayName) return { error: "Display name is required." };
  if (displayName.length > 60) return { error: "Display name is too long." };
  if (formData.get("ageConfirmed") !== "on") {
    return { error: "You must confirm you're 18 or over to enter." };
  }

  await upsertEarlyEntry({ season: NEXT_SEASON, email, displayName, ageConfirmed: true });
  revalidatePath("/2027");
  return {};
}

export async function saveEarlyTeam(playerIds: string[]): Promise<ActionState> {
  if (!isLocked()) return { error: NOT_OPEN };
  const email = await sessionEmail();
  if (!email) return { error: SIGNED_OUT };
  const entry = await getEarlyEntry(NEXT_SEASON, email);
  if (!entry) return { error: "Sign up first, then pick your team." };

  if (!Array.isArray(playerIds) || playerIds.length > 5 || new Set(playerIds).size !== playerIds.length) {
    return { error: "Pick up to 5 distinct players." };
  }
  const found = new Map((await getPlayersByIds(playerIds)).map((p) => [p.id, p]));
  if (found.size !== playerIds.length) return { error: "One or more players are invalid." };

  await saveEarlyPicks(
    entry,
    playerIds.map((playerId) => ({ playerId, team: found.get(playerId)!.team })),
  );
  revalidatePath("/2027");
  return {};
}

export async function removeEarlyEntry(): Promise<void> {
  const email = await sessionEmail();
  if (email) await deleteEarlyEntry(NEXT_SEASON, email);
  revalidatePath("/2027");
}
