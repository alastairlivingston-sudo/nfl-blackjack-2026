"use server";

import { signOut } from "@/auth";

/** Result of a form action: empty means it worked. */
export interface ActionState {
  error?: string;
}

export async function signOutAction(): Promise<void> {
  await signOut({ redirectTo: "/" });
}
