"use client";

import { useActionState } from "react";
import { Button, Card, CardSubtitle, CardTitle, Input } from "@/design";
import { saveEarlyProfile } from "./actions";
import type { ActionState } from "../entry/actions";

/** Name + 18+ check. Prefilled from this year's entry, so returning players just tap the button. */
export function EarlyProfileForm({ displayName, ageConfirmed }: { displayName: string; ageConfirmed: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveEarlyProfile, {});

  return (
    <Card>
      <CardTitle>Save your spot</CardTitle>
      <CardSubtitle>Then pick your players now, or come back to it later.</CardSubtitle>
      <form action={action} className="mt-4 space-y-3">
        <label className="block text-sm font-medium text-muted">
          Display name
          <Input name="displayName" defaultValue={displayName} required maxLength={60} className="mt-1" />
        </label>
        <label className="flex items-center gap-2 text-sm text-muted">
          <input
            type="checkbox"
            name="ageConfirmed"
            defaultChecked={ageConfirmed}
            required
            className="h-4 w-4 rounded border-border bg-surface-2"
          />
          I confirm I&apos;m 18 or over
        </label>
        {state.error ? <p className="text-sm text-danger">{state.error}</p> : null}
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Signing up…" : "Sign me up for 2027"}
        </Button>
      </form>
    </Card>
  );
}
