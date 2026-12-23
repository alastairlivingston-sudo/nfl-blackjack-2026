import Link from "next/link";
import { Button, Card, CardSubtitle, CardTitle, cn } from "@/design";
import { getSeasonState } from "@/lib/season-state";

/**
 * Nudge towards next season's sign-up page; renders nothing until sign-ups
 * open. Pass `mine` when the viewer's own sign-up is known; without it the
 * card is the generic pitch, so it's safe on cached pages like the scoreboard.
 */
export async function NextSeasonCard({ mine, className }: { mine?: { picked: number }; className?: string }) {
  const { next, signUpOpen } = await getSeasonState();
  if (!signUpOpen) return null;

  const subtitle = !mine
    ? "Sign up now and start picking. Change your players any time before kickoff."
    : mine.picked === 5
      ? "You're signed up with a full team. You can keep changing it until kickoff."
      : `You're signed up, with ${mine.picked} of 5 players picked.`;

  return (
    <Card className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
      <div className="min-w-0 flex-1 basis-56">
        <CardTitle>{mine ? `Your ${next} team` : `${next} sign-ups are open`}</CardTitle>
        <CardSubtitle>{subtitle}</CardSubtitle>
      </div>
      <Link href={`/${next}`}>
        <Button>{!mine ? "Start your team" : mine.picked === 5 ? "View team" : "Finish your team"}</Button>
      </Link>
    </Card>
  );
}
