import Link from "next/link";
import { Card, CardSubtitle, CardTitle, StatePill, type LineupState } from "@/design";
import type { ScoreboardRow } from "@/lib/db/queries";
import { BLACKJACK_TARGET } from "@/lib/scoring/score";

/** Ranked standings, shared by the live scoreboard and past seasons' archives. */
export function ScoreboardList({ rows }: { rows: ScoreboardRow[] }) {
  if (rows.length === 0) {
    return (
      <Card>
        <CardTitle>No entrants</CardTitle>
        <CardSubtitle>Nobody had a full lineup this season.</CardSubtitle>
      </Card>
    );
  }
  return (
    <Card className="divide-y divide-border p-0">
      {rows.map((row, i) => (
        <Row key={row.entrantId} row={row} position={i + 1} />
      ))}
    </Card>
  );
}

function Row({ row, position }: { row: ScoreboardRow; position: number }) {
  // Over 21 is out of contention whether or not the lineup is valid — grey it out
  // (the query already sorts these to the bottom).
  const busted = row.totalTd > BLACKJACK_TARGET;
  return (
    <Link href={`/entrants/${row.entrantId}`} className="block hover:bg-white/5">
      <div
        className={`flex items-center justify-between gap-3 px-4 py-3${busted ? " opacity-40 grayscale" : ""}`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="w-6 shrink-0 text-right text-sm font-bold tabular-nums text-muted">
            {row.rank ?? position}
          </span>
          <span className="truncate font-semibold">{row.displayName}</span>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className="font-mono text-sm font-bold tabular-nums">{row.totalTd} / 21</span>
          <StatePill state={row.state as LineupState} />
        </div>
      </div>
    </Link>
  );
}
