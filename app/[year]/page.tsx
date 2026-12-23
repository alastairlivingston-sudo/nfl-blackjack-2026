import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { Button, Card, CardSubtitle, CardTitle, Container } from "@/design";
import { getDraftPicks, getEntrantByEmail, getScoreboard, type Entrant } from "@/lib/db/queries";
import { rosterChangeNote } from "@/lib/early";
import { FIRST_SEASON, type SeasonState } from "@/lib/season";
import { getSeasonState } from "@/lib/season-state";
import { PlayerPicker } from "../entry/PlayerPicker";
import { signInForNextSeason } from "../login/actions";
import { GoogleSignIn } from "../login/GoogleSignIn";
import { ScoreboardList } from "../scoreboard/ScoreboardList";
import { joinNextSeason, saveNextProfile, saveNextTeam } from "./actions";
import { JoinButton } from "./JoinButton";
import { NextProfileForm } from "./NextProfileForm";
import { RemoveEntryButton } from "./RemoveEntryButton";

/**
 * One URL per season that changes role as time passes: sign-up page for the
 * next season, the scoreboard once it's live, then its archive. A link posted
 * at sign-up time never goes stale. (/2025 predates the app and is its own page.)
 */
type Role = "next" | "live" | "archive";

function roleOf(year: string, s: SeasonState): Role | null {
  if (!/^\d{4}$/.test(year)) return null;
  const season = Number(year);
  if (season === s.next) return "next";
  if (season === s.live) return "live";
  return season >= FIRST_SEASON && season < s.live ? "archive" : null;
}

interface Props {
  params: Promise<{ year: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { year } = await params;
  const role = roleOf(year, await getSeasonState());
  if (role === "archive") return { title: `${year} results · Touchdown Blackjack` };
  if (role !== "next") return {};
  const title = `${year} sign-ups are open · Touchdown Blackjack`;
  const description =
    "Pick 5 NFL players and chase exactly 21 non-passing touchdowns. Sign up now and change your team any time before kickoff.";
  return {
    title,
    description,
    openGraph: { title, description, url: `/${year}`, siteName: "Touchdown Blackjack", type: "website" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function SeasonPage({ params }: Props) {
  const { year } = await params;
  const state = await getSeasonState();
  const role = roleOf(year, state);
  if (!role) notFound();
  if (role === "live") redirect("/scoreboard");
  if (role === "archive") return <Archive season={Number(year)} />;

  return (
    <Container className="space-y-4 py-8">
      <header>
        <p className="text-sm font-semibold uppercase tracking-widest text-violet-300">{state.next} Season</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Get in early for {state.next}</h1>
        <p className="mt-2 text-muted">
          Sign up now and start your team. Rosters update daily, so you&apos;ll see trades and new
          signings here, and draft picks once they&apos;re on a roster.
        </p>
      </header>
      {state.signUpOpen ? (
        <SignUp state={state} />
      ) : (
        <Card>
          <CardTitle>Sign-ups open on 1 December</CardTitle>
          <CardSubtitle>The {state.live} season is still in full swing.</CardSubtitle>
          <Link href="/scoreboard" className="mt-4 inline-block">
            <Button>View scoreboard</Button>
          </Link>
        </Card>
      )}
    </Container>
  );
}

async function Archive({ season }: { season: number }) {
  return (
    <Container className="space-y-6 py-8">
      <header>
        <p className="text-sm font-semibold uppercase tracking-widest text-violet-300">{season} Season</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Final results</h1>
        <p className="mt-2 text-muted">
          How {season} finished, ranked by how close each lineup landed to 21. Tap an entrant to see
          their five picks.
        </p>
      </header>
      <ScoreboardList rows={await getScoreboard(season)} />
    </Container>
  );
}

async function SignUp({ state }: { state: SeasonState }) {
  const { live, next } = state;
  const session = await auth();
  const email = session?.user?.email;

  if (!email) {
    return (
      <>
        <Card>
          <CardTitle>Sign up for {next}</CardTitle>
          <CardSubtitle>
            Use your Google account. If you played this year, use the same one and there&apos;s nothing to fill in.
          </CardSubtitle>
          <GoogleSignIn action={signInForNextSeason} path={`/${next}`} />
        </Card>
        <HowItWorks state={state} />
      </>
    );
  }

  const entrant = await getEntrantByEmail(email, next);
  if (!entrant) {
    const previous = await getEntrantByEmail(email, live);
    return (
      <>
        {previous?.ageConfirmed ? (
          <JoinButton season={next} displayName={previous.displayName} join={joinNextSeason.bind(null, next)} />
        ) : (
          <NextProfileForm
            season={next}
            save={saveNextProfile.bind(null, next)}
            initial={{
              displayName: (previous?.displayName ?? session.user?.name ?? "").slice(0, 60),
              socialHandle: previous?.socialHandle ?? "",
              tagConsent: previous?.tagConsent ?? false,
              ageConfirmed: previous?.ageConfirmed ?? false,
            }}
          />
        )}
        <HowItWorks state={state} />
      </>
    );
  }

  return (
    <>
      <PlayerPicker
        initialPlayers={await resolvePicks(entrant)}
        save={saveNextTeam.bind(null, next)}
        title={`${entrant.displayName}'s ${next} team`}
        subtitle="You're signed up. Save as many players as you like now, and change them any time before kickoff."
      />
      <HowItWorks state={state} />
      <details>
        <summary className="cursor-pointer text-sm text-muted">Edit my details</summary>
        <div className="mt-3">
          <NextProfileForm
            season={next}
            signedUp
            save={saveNextProfile.bind(null, next)}
            initial={{
              displayName: entrant.displayName,
              socialHandle: entrant.socialHandle ?? "",
              tagConsent: entrant.tagConsent,
              ageConfirmed: entrant.ageConfirmed,
            }}
          />
        </div>
      </details>
      <RemoveEntryButton season={next} />
    </>
  );
}

/** Saved picks with today's team, plus a note on anyone who has moved since. */
async function resolvePicks(entrant: Entrant) {
  return (await getDraftPicks(entrant.id)).map(({ teamAtPick, ...p }) => ({
    ...p,
    note: rosterChangeNote(teamAtPick, p.team),
  }));
}

function HowItWorks({ state }: { state: SeasonState }) {
  const kickoff = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    dateStyle: "full",
    timeStyle: "short",
  }).format(state.nextKickoff);
  return (
    <Card>
      <CardTitle>How it works</CardTitle>
      <ul className="mt-3 space-y-2 text-sm text-muted">
        <li>• Your team stays private until Week 1 kicks off.</li>
        <li>
          • {state.kickoffConfirmed
            ? `Teams lock at kickoff: ${kickoff} (UK time).`
            : `Teams lock at kickoff in early September ${state.next}. We'll show the exact time here once the NFL announces it.`}
        </li>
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
