"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Button, Card, CardTitle, CardSubtitle, Input, PlayerRow } from "@/design";
import type { ActionState } from "./actions";

/** A player as shown in a lineup row — all the picker needs to render one. */
export interface PickedPlayer {
  id: string;
  fullName: string;
  team: string | null;
  position: string;
  /** Optional heads-up under the row, e.g. "Traded: was DAL when you picked". */
  note?: string;
}

interface PlayerOption extends PickedPlayer {
  searchName: string;
  /** Only in the static fallback file, where `false` means "not pickable". */
  active?: boolean;
  freeAgent?: boolean;
}

export function PlayerPicker({
  initialPlayers,
  save,
  title,
  subtitle,
}: {
  initialPlayers: PickedPlayer[];
  save: (playerIds: string[]) => Promise<ActionState>;
  title: string;
  subtitle: string;
}) {
  const [players, setPlayers] = useState<PlayerOption[]>([]);
  const [selected, setSelected] = useState<PickedPlayer[]>(initialPlayers);
  const [query, setQuery] = useState("");
  const [showFreeAgents, setShowFreeAgents] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    // /api/players is the live pool (moves with the nightly roster refresh);
    // the static file is the build-time snapshot, used only if the route fails.
    async function load() {
      for (const url of ["/api/players", "/players.json"]) {
        try {
          const res = await fetch(url);
          if (!res.ok) continue;
          const all: PlayerOption[] = await res.json();
          if (!cancelled) setPlayers(all.filter((p) => p.active !== false));
          return;
        } catch {
          // try the fallback
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedIds = useMemo(() => new Set(selected.map((p) => p.id)), [selected]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return players.filter((p) => !selectedIds.has(p.id) && p.searchName.includes(q));
  }, [players, query, selectedIds]);
  const results = matches.filter((p) => showFreeAgents || !p.freeAgent).slice(0, 8);
  // Without this, searching for an out-of-contract player just looks broken.
  const hiddenFreeAgents = showFreeAgents ? 0 : matches.filter((p) => p.freeAgent).length;

  function addPlayer(player: PickedPlayer) {
    if (selected.length >= 5) return;
    setSelected((prev) => [...prev, player]);
    setQuery("");
    setSaved(false);
  }

  function removePlayer(id: string) {
    setSelected((prev) => prev.filter((p) => p.id !== id));
    setSaved(false);
  }

  function handleSubmit() {
    setError(undefined);
    setSaved(false);
    startTransition(async () => {
      const result = await save(selected.map((p) => p.id));
      if (result.error) {
        setError(result.error);
      } else {
        setSaved(true);
        setSelected((prev) => prev.map((p) => ({ ...p, note: undefined })));
      }
    });
  }

  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      <CardSubtitle>{subtitle}</CardSubtitle>

      <div className="mt-4 space-y-2">
        {selected.map((p) => (
          <div key={p.id}>
            <PlayerRow
              name={p.fullName}
              team={p.team ?? "FA"}
              position={p.position}
              trailing={
                <Button variant="ghost" size="sm" onClick={() => removePlayer(p.id)}>
                  Remove
                </Button>
              }
            />
            {p.note ? <p className="mt-1 px-1 text-xs text-warning">{p.note}</p> : null}
          </div>
        ))}
      </div>

      {selected.length < 5 ? (
        <div className="relative mt-3">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search players…"
          />
          {results.length > 0 ? (
            <div className="absolute z-10 mt-1 w-full space-y-1 rounded-xl border border-border bg-surface p-1.5 shadow-lg">
              {results.map((p) => (
                <button key={p.id} type="button" className="block w-full text-left" onClick={() => addPlayer(p)}>
                  <PlayerRow name={p.fullName} team={p.team ?? "FA"} position={p.position} />
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {selected.length < 5 ? (
        <div className="mt-3 space-y-1">
          <label className="flex items-center gap-2 text-sm text-muted">
            <input
              type="checkbox"
              checked={showFreeAgents}
              onChange={(e) => setShowFreeAgents(e.target.checked)}
              className="h-4 w-4 rounded border-border bg-surface-2"
            />
            Include free agents (no team right now)
          </label>
          {results.length === 0 && hiddenFreeAgents > 0 ? (
            <p className="text-xs text-warning">
              {hiddenFreeAgents === 1 ? "1 free agent matches" : `${hiddenFreeAgents} free agents match`} your
              search. Tick the box to see {hiddenFreeAgents === 1 ? "them" : "them all"}.
            </p>
          ) : null}
        </div>
      ) : null}

      {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
      {saved ? <p className="mt-3 text-sm text-success">{selected.length === 5 ? "Lineup saved." : `Saved — ${selected.length} of 5 picked.`}</p> : null}

      <Button className="mt-4" disabled={pending} onClick={handleSubmit}>
        {pending ? "Saving…" : selected.length === 5 ? "Save lineup" : "Save for now"}
      </Button>
    </Card>
  );
}
