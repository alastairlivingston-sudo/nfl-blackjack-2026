import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Manrope } from "next/font/google";
import "./globals.css";
import { Header, Footer } from "@/design";
import { liveSeason } from "@/lib/season-state";
import { AuthNav } from "./AuthNav";
import { MobileNav } from "./MobileNav";
import { StaleBuildBanner } from "./StaleBuildBanner";

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
  display: "swap",
});

// The signed-in nav already makes every page render per request. Saying so stops
// the build from trying to prerender them, which would need a database that's
// reachable and fully migrated (preview builds don't migrate; see lib/db/migrate.ts).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Touchdown Blackjack",
  description:
    "Pick 5 NFL players. Chase 21 non-passing touchdowns across the season. Don't bust.",
};

/** Follows the calendar: /2025 during the 2026 season, /2026 during 2027, and so on. */
async function LastYearLink({ className }: { className: string }) {
  return (
    <Link href={`/${(await liveSeason()) - 1}`} className={className}>
      Last Year
    </Link>
  );
}

function NavLinks({ stacked }: { stacked?: boolean }) {
  const linkClass = stacked
    ? "rounded-lg px-2 py-2 text-sm font-medium text-violet-200 hover:bg-white/10 hover:text-white"
    : "whitespace-nowrap text-sm font-medium text-violet-200 hover:text-white";
  return (
    <>
      <Link href="/scoreboard" className={linkClass}>
        Scoreboard
      </Link>
      <Link href="/players" className={linkClass}>
        Players
      </Link>
      <Suspense>
        <LastYearLink className={linkClass} />
      </Suspense>
      <Link href="/rules" className={linkClass}>
        Rules
      </Link>
      <Link href="/feedback" className={linkClass}>
        Feedback
      </Link>
      <Link href="/play" className={linkClass}>
        21 Generator
      </Link>
      <Suspense
        fallback={
          <Link href="/login" className={linkClass}>
            Sign in
          </Link>
        }
      >
        <AuthNav className={linkClass} />
      </Suspense>
    </>
  );
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${manrope.variable} h-full`}>
      <body className="flex min-h-full flex-col bg-background text-foreground antialiased">
        <StaleBuildBanner />
        <Header
          right={
            <>
              <nav className="hidden items-center gap-4 lg:flex">
                <NavLinks />
              </nav>
              <MobileNav>
                <NavLinks stacked />
              </MobileNav>
            </>
          }
        />
        <main className="flex-1">{children}</main>
        <Footer justGivingUrl={process.env.JUSTGIVING_URL} />
      </body>
    </html>
  );
}
