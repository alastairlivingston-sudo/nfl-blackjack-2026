import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/auth";
import { Button, Card, CardSubtitle, CardTitle, Container } from "@/design";
import { getEarlyEntry, getEntrantByEmail, getPlayersByIds, type EarlyEntry } from "@/lib/db/queries";
import { rosterChangeNote } from "@/lib/early";
import { isLocked } from "@/lib/lock";
import { NEXT_SEASON } from "@/lib/season";
import { PlayerPicker } from "../entry/PlayerPicker";
import { signInForNextSeason } from "../login/actions";
import { GoogleSignIn } from "../login/GoogleSignIn";
import { saveEarlyTeam } from "./actions";
import { EarlyProfileForm } from "./EarlyProfileForm";
import { RemoveEntryButton } from "./RemoveEntryButton";

const title = `${NEXT_SEASON} sign-ups are open · Touchdown Blackjack`;
const description = "Pick 5 NFL players and chase exactly 21 non-passing touchdowns. Sign up now and change your team any time before kickoff.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, url: "/2027", siteName: "Touchdown Blackjack", type: "website" },
  twitter: { card: "summary_large_image", title, description },
};

export default async function EarlySignUpPage() {
  return (
    <Container className="space-y-4 py-8">
      <header>
        <p className="text-sm font-semibold uppercase tracking-widest text-violet-300">{NEXT_SEASON} Season</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Get in early for {NEXT_SEASON}</h1>
        <p className="mt-2 text-muted">
          Sign up now and start your team. Rosters update daily, so you&apos;ll see trades and new
          signings here, and draft picks once they&apos;re on a roster.
        </p>
      </header>
      {isLocked() ? <SignUp /> : <NotOpen />}
    </Container>
  );
}

function NotOpen() {
  return (
    <Card>
      <CardTitle>Early sign-ups aren&apos;t open</CardTitle>
      <CardSubtitle>Entries for the current game are still open, so head there first.</CardSubtitle>
      <Link href="/entry" className="mt-4 inline-block">
        <Button>Go to my entry</Button>
      </Link>
    </Card>
  );
}

async function SignUp() {
  const session = await auth();
  const email = session?.user?.email;

  if (!email) {
    return (
      <>
        <Card>
          <CardTitle>Sign up for {NEXT_SEASON}</CardTitle>
          <CardSubtitle>
            Use your Google account. If you played this year, use the same one and your name carries over.
          </CardSubtitle>
          <GoogleSignIn action={signInForNextSeason} path="/2027" />
        </Card>
        <HowItWorks />
      </>
    );
  }

  const entry = await getEarlyEntry(NEXT_SEASON, email);
  if (!entry) {
    const entrant = await getEntrantByEmail(email);
    return (
      <>
        <EarlyProfileForm
          displayName={(entrant?.displayName ?? session.user?.name ?? "").slice(0, 60)}
          ageConfirmed={entrant?.ageConfirmed ?? false}
        />
        <HowItWorks />
      </>
    );
  }

  return (
    <>
      <PlayerPicker
        initialPlayers={await resolvePicks(entry)}
        save={saveEarlyTeam}
        title={`${entry.displayName}'s ${NEXT_SEASON} team`}
        subtitle="You're signed up. Save as many players as you like now, and change them any time before kickoff."
        allowPartial
      />
      <HowItWorks />
      <RemoveEntryButton />
    </>
  );
}

/** Saved picks with today's team, plus a note on anyone who has moved since. */
async function resolvePicks(entry: EarlyEntry) {
  const byId = new Map((await getPlayersByIds(entry.picks.map((p) => p.playerId))).map((p) => [p.id, p]));
  return entry.picks.flatMap(({ playerId, team: savedTeam }) => {
    const p = byId.get(playerId);
    if (!p) return [];
    return [
      { id: p.id, fullName: p.fullName, team: p.team, position: p.position, note: rosterChangeNote(savedTeam, p.team) },
    ];
  });
}

function HowItWorks() {
  return (
    <Card>
      <CardTitle>How it works</CardTitle>
      <ul className="mt-3 space-y-2 text-sm text-muted">
        <li>• Your team stays private until Week 1 kicks off.</li>
        <li>• Have 5 players saved at kickoff and you&apos;re in. There&apos;s nothing else to confirm.</li>
        <li>
          • Ties go to whoever settled on their team first. Changing a player restarts your clock, so
          picking early only helps if you stick with it.
        </li>
        <li>• We won&apos;t email or message you, so check back here or follow @TD_Blackjack on X.</li>
      </ul>
    </Card>
  );
}
