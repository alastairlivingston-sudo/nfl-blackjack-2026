import Link from "next/link";
import { Button, Card, CardTitle, CardSubtitle, PlayerRow, ScoreMeter, StatePill } from "@/design";
import { auth } from "@/auth";
import { getEarlyEntry, getEntrantByEmail, getEntrantPickIds, getLineup } from "@/lib/db/queries";
import { isLocked } from "@/lib/lock";
import { NEXT_SEASON } from "@/lib/season";
import { NextSeasonCard } from "./NextSeasonCard";

/**
 * Marketing hero shown to signed-out visitors (and as the Suspense fallback so
 * the page still paints instantly before the personalized version streams in).
 */
export function SignedOutHero() {
  const locked = isLocked();
  return (
    <>
      <section className="text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-violet-300">2026 Season</p>
        <h1 className="mt-2 text-4xl font-extrabold tracking-tight sm:text-5xl">
          Pick 5. Chase <span className="text-violet-300">21</span>. Don&apos;t bust.
        </h1>
        <p className="mx-auto mt-4 max-w-md text-muted">
          Draft five NFL players and add up their non-passing touchdowns across weeks 1&ndash;18. Hit
          exactly 21 for blackjack &mdash; go over and you&apos;re out.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {locked ? (
            <Link href="/2027">
              <Button size="lg">Start your {NEXT_SEASON} team</Button>
            </Link>
          ) : (
            <Link href="/entry">
              <Button size="lg">Sign up &amp; enter</Button>
            </Link>
          )}
          <Link href="/scoreboard">
            <Button size="lg" variant="secondary">
              View scoreboard
            </Button>
          </Link>
        </div>
        {locked ? (
          <p className="mt-3 text-sm text-muted">
            2026 entries are closed, but {NEXT_SEASON} sign-ups are open now.
          </p>
        ) : null}
      </section>

      {/* Example scored lineup — showcases the components (marketing; signed-out only) */}
      <Card className="mt-10">
        <div className="flex items-start justify-between">
          <div>
            <CardTitle>Example lineup</CardTitle>
            <CardSubtitle>How a scored entry looks</CardSubtitle>
          </div>
          <StatePill state="blackjack" />
        </div>

        <div className="mt-4 space-y-2">
          <PlayerRow name="Christian McCaffrey" team="SF · RB" position="RB" trailing={<Tds n={6} />} />
          <PlayerRow name="CeeDee Lamb" team="DAL · WR" position="WR" trailing={<Tds n={5} />} />
          <PlayerRow name="Travis Kelce" team="KC · TE" position="TE" trailing={<Tds n={4} />} />
          <PlayerRow name="Jalen Hurts" team="PHI · QB" position="QB" trailing={<Tds n={3} />} />
          <PlayerRow name="Bijan Robinson" team="ATL · RB" position="RB" trailing={<Tds n={3} />} />
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-border pt-4">
          <span className="text-sm text-muted">Total non-passing TDs</span>
          <ScoreMeter total={21} state="blackjack" />
        </div>
      </Card>

      {/* Rules */}
      <Card className="mt-6">
        <CardTitle>How it works</CardTitle>
        <ul className="mt-3 space-y-2 text-sm text-muted">
          <li>• Pick exactly 5 players before Week 1 kicks off.</li>
          <li>• Score = their combined rushing, receiving, return &amp; recovery TDs, weeks 1&ndash;18.</li>
          <li>• Every player must score at least one, or the lineup is invalid.</li>
          <li>• Hit exactly 21 to win — ties go to the earliest entry. If no one hits 21, prizes are given away by random draw.</li>
        </ul>
      </Card>
    </>
  );
}

function Tds({ n }: { n: number }) {
  return (
    <span className="font-mono text-sm font-bold tabular-nums text-foreground">
      {n} <span className="font-sans font-medium text-muted">TD</span>
    </span>
  );
}

/**
 * Per-request hero. Signed-out visitors get the marketing pitch; signed-in
 * users get their own entry (view/edit) plus a nudge to play the 21 Generator,
 * instead of being pointed back at the sign-up flow.
 */
export async function HomeHero() {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return <SignedOutHero />;

  const entrant = await getEntrantByEmail(email);
  const locked = isLocked();
  const early = locked ? await getEarlyEntry(NEXT_SEASON, email) : null;
  const nextSeason = locked ? (
    <NextSeasonCard className="mt-4" early={early ? { picked: early.picks.length } : undefined} />
  ) : null;
  const greeting = entrant?.displayName ?? session.user?.name ?? "you";

  // No entry yet — nudge them to set one up, then play.
  if (!entrant) {
    if (locked) {
      return (
        <>
          <PersonalHero
            title={`Welcome, ${early?.displayName ?? greeting}`}
            subtitle="2026 entries are closed. Follow along on the scoreboard, or play the 21 Generator."
            primary={{ href: "/play", label: "🎲 Play the 21 Generator" }}
          />
          {nextSeason}
        </>
      );
    }
    return (
      <PersonalHero
        title={`Welcome, ${greeting}`}
        subtitle="You're signed in but haven't entered yet. Set up your lineup before Week 1 kicks off."
        primary={{ href: "/entry", label: "Set up your entry" }}
      />
    );
  }

  const submitted = Boolean(entrant.submittedAt);
  const pickIds = await getEntrantPickIds(entrant.id);
  const lineup = submitted ? await getLineup(entrant.id) : [];

  const subtitle = submitted
    ? locked
      ? "Entries are locked — here's your final lineup."
      : "Your lineup is in. You can still edit it until Week 1 kicks off."
    : `You've started your entry — ${pickIds.length} of 5 picked. Finish before Week 1 to be in.`;

  return (
    <>
      <PersonalHero
        title={`Welcome back, ${entrant.displayName}`}
        subtitle={subtitle}
        primary={
          submitted
            ? { href: "/play", label: "🎲 Play the 21 Generator" }
            : { href: "/entry", label: "Finish your entry" }
        }
        secondary={
          submitted
            ? { href: "/entry", label: locked ? "View entry" : "Edit entry" }
            : { href: "/play", label: "🎲 Play the 21 Generator" }
        }
      >
        {lineup.length > 0 ? (
          <div className="mt-4 space-y-2 text-left">
            {lineup.map((p) => (
              <PlayerRow key={p.playerId} name={p.fullName} team={p.team ?? "FA"} position={p.position} />
            ))}
          </div>
        ) : null}
      </PersonalHero>
      {nextSeason}
    </>
  );
}

function PersonalHero({
  title,
  subtitle,
  primary,
  secondary,
  children,
}: {
  title: string;
  subtitle: string;
  primary: { href: string; label: string };
  secondary?: { href: string; label: string };
  children?: React.ReactNode;
}) {
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      <CardSubtitle>{subtitle}</CardSubtitle>
      {children}
      <div className="mt-4 flex flex-wrap gap-3">
        <Link href={primary.href}>
          <Button size="lg">{primary.label}</Button>
        </Link>
        {secondary ? (
          <Link href={secondary.href}>
            <Button size="lg" variant="secondary">
              {secondary.label}
            </Button>
          </Link>
        ) : null}
        <Link href="/scoreboard">
          <Button size="lg" variant="secondary">
            Scoreboard
          </Button>
        </Link>
      </div>
    </Card>
  );
}
