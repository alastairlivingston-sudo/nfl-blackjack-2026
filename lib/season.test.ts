import { test } from "node:test";
import assert from "node:assert/strict";
import { estimatedKickoff, seasonStateAt } from "./season";

const at = (iso: string, kickoffs: [number, string][] = []) =>
  seasonStateAt(new Date(iso), new Map(kickoffs.map(([s, d]) => [s, new Date(d)])));

test("SS1: the estimate is 8pm Eastern on the Wednesday after Labor Day", () => {
  assert.equal(estimatedKickoff(2026).toISOString(), "2026-09-10T00:00:00.000Z"); // real one: 00:20
  assert.equal(estimatedKickoff(2027).toISOString(), "2027-09-09T00:00:00.000Z"); // Labor Day 6 Sept
  assert.equal(estimatedKickoff(2025).toISOString(), "2025-09-04T00:00:00.000Z"); // Labor Day 1 Sept
  assert.equal(estimatedKickoff(2030).toISOString(), "2030-09-05T00:00:00.000Z"); // Labor Day 2 Sept
});

test("SS2: New Year doesn't end the season; kickoff does", () => {
  assert.equal(at("2026-12-31T23:59:00Z").live, 2026);
  assert.equal(at("2027-01-01T00:00:00Z").live, 2026);
  const kick: [number, string][] = [[2027, "2027-09-10T00:20:00Z"]];
  assert.equal(at("2027-09-10T00:19:59Z", kick).live, 2026);
  const after = at("2027-09-10T00:20:00Z", kick);
  assert.deepEqual([after.live, after.next, after.kickoffConfirmed], [2027, 2028, false]);
  assert.equal(at("2029-01-01T00:00:00Z").live, 2028, "keeps rolling with no schedule stored at all");
});

test("SS3: sign-ups run from 1 December to kickoff", () => {
  assert.equal(at("2026-12-23T00:00:00Z").signUpOpen, true);
  assert.equal(at("2027-08-01T00:00:00Z").signUpOpen, true);
  assert.equal(at("2027-10-01T00:00:00Z").signUpOpen, false);
  assert.equal(at("2027-12-01T00:00:00Z").signUpOpen, true);
});
