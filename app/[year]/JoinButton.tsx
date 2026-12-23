"use client";

import { useActionState } from "react";
import { Button, Card, CardSubtitle, CardTitle } from "@/design";
import type { ActionState } from "../entry/actions";

/** One-tap sign-up for anyone who played the live season: we already have their details. */
export function JoinButton({
  season,
  displayName,
  join,
}: {
  season: number;
  displayName: string;
  join: () => Promise<ActionState>;
}) {
  const [state, action, pending] = useActionState<ActionState>(join, {});
  return (
    <Card>
      <CardTitle>Welcome back, {displayName}</CardTitle>
      <CardSubtitle>We&apos;ll use the same details as this year. You can change them later.</CardSubtitle>
      <form action={action} className="mt-4 space-y-3">
        {state.error ? <p className="text-sm text-danger">{state.error}</p> : null}
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Signing up…" : `Sign me up for ${season}`}
        </Button>
      </form>
    </Card>
  );
}
