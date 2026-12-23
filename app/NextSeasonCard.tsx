import Link from "next/link";
import { Button, Card, CardSubtitle, CardTitle, cn } from "@/design";
import { NEXT_SEASON } from "@/lib/season";

/**
 * Nudge towards the early sign-up page, shown once this year's entries are
 * closed. Pass `early` when the viewer's own sign-up is known; without it the
 * card is the generic pitch, so it's safe on cached pages like the scoreboard.
 */
export function NextSeasonCard({
  early,
  className,
}: {
  early?: { picked: number };
  className?: string;
}) {
  const subtitle = !early
    ? "Sign up now and start picking. Change your players any time before kickoff."
    : early.picked === 5
      ? "You're signed up with a full team. You can keep changing it until kickoff."
      : `You're signed up, with ${early.picked} of 5 players picked.`;

  return (
    <Card className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
      <div className="min-w-0 flex-1 basis-56">
        <CardTitle>{early ? `Your ${NEXT_SEASON} team` : `${NEXT_SEASON} sign-ups are open`}</CardTitle>
        <CardSubtitle>{subtitle}</CardSubtitle>
      </div>
      <Link href="/2027">
        <Button>{!early ? "Start your team" : early.picked === 5 ? "View team" : "Finish your team"}</Button>
      </Link>
    </Card>
  );
}
