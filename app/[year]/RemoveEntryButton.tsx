"use client";

import { useState, useTransition } from "react";
import { Button } from "@/design";
import { removeNextEntry } from "./actions";

/** Two-step so a stray tap can't wipe someone's team. */
export function RemoveEntryButton({ season }: { season: number }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [pending, startTransition] = useTransition();

  if (!confirming) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
        Remove my sign-up
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted">This deletes your {season} team.</span>
      <Button
        variant="danger"
        size="sm"
        disabled={pending}
        onClick={() => startTransition(async () => setError((await removeNextEntry(season)).error))}
      >
        {pending ? "Removing…" : "Yes, remove"}
      </Button>
      <Button variant="ghost" size="sm" disabled={pending} onClick={() => setConfirming(false)}>
        Keep it
      </Button>
      {error ? <p className="w-full text-sm text-danger">{error}</p> : null}
    </div>
  );
}
