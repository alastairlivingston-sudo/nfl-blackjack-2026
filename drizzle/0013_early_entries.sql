CREATE TABLE "early_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"season" smallint NOT NULL,
	"email" text NOT NULL,
	"display_name" text NOT NULL,
	"age_confirmed" boolean DEFAULT false NOT NULL,
	"picks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"picks_changed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "early_entries_season_email_unique" UNIQUE("season","email")
);
