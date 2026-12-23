import { drizzle } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";
import { migrate } from "drizzle-orm/neon-http/migrator";

async function main() {
  // Vercel previews share the live database, so migrating there would change
  // production before the branch is merged. Only production deploys migrate.
  if (process.env.VERCEL_ENV === "preview") {
    console.log("Preview build: skipping migrations.");
    return;
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. Add a Neon connection string to .env.local.");
  }
  const db = drizzle(neon(url));
  console.log("Running migrations...");
  await migrate(db, { migrationsFolder: "./drizzle" });
  console.log("Migrations complete.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
