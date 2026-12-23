import type { MetadataRoute } from "next";
import { getSeasonState } from "@/lib/season-state";

function baseUrl(): string {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL;
  return host ? `https://${host}` : "http://localhost:3000";
}

// Per-request so it follows the season; a build-time copy would go stale.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { next } = await getSeasonState();
  const base = baseUrl();
  const routes = ["", "/scoreboard", `/${next}`, "/players", "/teams", "/play", "/rules", "/privacy", "/feedback", "/login"];
  return routes.map((route) => ({
    url: `${base}${route}`,
    lastModified: new Date(),
  }));
}
