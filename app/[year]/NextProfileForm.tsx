"use client";

import { useActionState } from "react";
import { Button, Card, CardSubtitle, CardTitle, Input } from "@/design";
import type { ActionState } from "../entry/actions";

interface Details {
  displayName: string;
  socialHandle: string;
  tagConsent: boolean;
  ageConfirmed: boolean;
}

/** Details for people new to the game, and for editing after sign-up. Returning players get JoinButton instead. */
export function NextProfileForm({
  season,
  initial,
  save,
  signedUp = false,
}: {
  season: number;
  initial: Details;
  save: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  signedUp?: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(save, {});
  const checkbox = "h-4 w-4 rounded border-border bg-surface-2";

  return (
    <Card>
      <CardTitle>{signedUp ? "Your details" : "Save your spot"}</CardTitle>
      <CardSubtitle>
        {signedUp
          ? "Your display name shows on the public scoreboard."
          : "Then pick your players now, or come back to it later."}
      </CardSubtitle>
      <form action={action} className="mt-4 space-y-3">
        <label className="block text-sm font-medium text-muted">
          Display name
          <Input name="displayName" defaultValue={initial.displayName} required maxLength={60} className="mt-1" />
        </label>
        <label className="block text-sm font-medium text-muted">
          Social handle (optional)
          <Input
            name="socialHandle"
            defaultValue={initial.socialHandle}
            maxLength={60}
            placeholder="@handle"
            className="mt-1"
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" name="tagConsent" defaultChecked={initial.tagConsent} className={checkbox} />
          Happy to be tagged in updates
        </label>
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" name="ageConfirmed" defaultChecked={initial.ageConfirmed} required className={checkbox} />
          I confirm I&apos;m 18 or over
        </label>
        {state.error ? <p className="text-sm text-danger">{state.error}</p> : null}
        <Button type="submit" size={signedUp ? "md" : "lg"} variant={signedUp ? "secondary" : "primary"} disabled={pending}>
          {pending ? "Saving…" : signedUp ? "Save details" : `Sign me up for ${season}`}
        </Button>
      </form>
    </Card>
  );
}
