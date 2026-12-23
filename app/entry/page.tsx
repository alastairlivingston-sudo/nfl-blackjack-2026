import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { Card, CardTitle, CardSubtitle, Container, PlayerRow } from "@/design";
import { getEntrantByEmail, getLineup } from "@/lib/db/queries";
import { liveSeason } from "@/lib/season-state";
import { NextSeasonCard } from "../NextSeasonCard";
import { SignOutButton } from "./SignOutButton";

/** Your entry in the live season — always locked. Next season's team is edited at /[year]. */
export default async function EntryPage() {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) redirect("/login");

  const season = await liveSeason();
  const entrant = await getEntrantByEmail(email, season);
  const entered = entrant?.submittedAt ? entrant : null;
  const lineup = entered ? await getLineup(entered.id) : [];

  return (
    <Container className="space-y-4 py-8">
      <div className="flex justify-end">
        <SignOutButton />
      </div>
      {entered ? (
        <>
          <Card>
            <CardTitle>{entered.displayName}</CardTitle>
            <CardSubtitle>{season} entries are locked — here&apos;s your final lineup.</CardSubtitle>
          </Card>
          <div className="space-y-2">
            {lineup.map((p) => (
              <PlayerRow key={p.playerId} name={p.fullName} team={p.team ?? "FA"} position={p.position} />
            ))}
          </div>
        </>
      ) : (
        <Card>
          <CardTitle>{season} entries are closed</CardTitle>
          <CardSubtitle>Week 1 has kicked off and you didn&apos;t submit a lineup.</CardSubtitle>
        </Card>
      )}
      <NextSeasonCard />
    </Container>
  );
}
