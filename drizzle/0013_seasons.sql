CREATE TABLE "season_schedule" (
	"season" smallint PRIMARY KEY NOT NULL,
	"kickoff_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "entrants" DROP CONSTRAINT "entrants_email_unique";--> statement-breakpoint
ALTER TABLE "entrants" ADD COLUMN "season" smallint DEFAULT 2026 NOT NULL;--> statement-breakpoint
ALTER TABLE "picks" ADD COLUMN "team_at_pick" text;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "free_agent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "entrants" ADD CONSTRAINT "entrants_season_email_unique" UNIQUE("season","email");
