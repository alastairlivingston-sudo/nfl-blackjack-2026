/**
 * What to tell someone about a player in their next-season team whose situation has
 * moved since they saved: `savedTeam` is the snapshot, `team` today's roster
 * (null = not on one). Undefined when nothing changed.
 */
export function rosterChangeNote(savedTeam: string | null, team: string | null): string | undefined {
  if (team === savedTeam) return undefined;
  if (team === null) return `No longer on a roster (was ${savedTeam}). You can keep or swap them.`;
  if (savedTeam === null) return `Signed with ${team} since you picked them.`;
  return `Now with ${team} (was ${savedTeam} when you picked them).`;
}
