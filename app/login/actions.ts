"use server";

import { signIn } from "@/auth";
import { getSeasonState } from "@/lib/season-state";

export async function signInWithGoogle(): Promise<void> {
  // Throws a redirect to Google's consent screen; Next handles it, so we must
  // not wrap this in a try/catch that would swallow the NEXT_REDIRECT signal.
  await signIn("google", { redirectTo: "/entry" });
}

/** Same sign-in, but back to next season's sign-up page rather than this year's entry. */
export async function signInForNextSeason(): Promise<void> {
  await signIn("google", { redirectTo: `/${(await getSeasonState()).next}` });
}
