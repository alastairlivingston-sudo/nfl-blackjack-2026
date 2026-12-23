import { test } from "node:test";
import assert from "node:assert/strict";
import { rosterChangeNote } from "./early";

test("EN1: roster notes cover trades, cuts and signings, and stay quiet otherwise", () => {
  assert.equal(rosterChangeNote("DAL", "DAL"), undefined);
  assert.equal(rosterChangeNote(null, null), undefined);
  assert.match(rosterChangeNote("DAL", "CHI")!, /Now with CHI \(was DAL/);
  assert.match(rosterChangeNote("DAL", null)!, /No longer on a roster \(was DAL\)/);
  assert.match(rosterChangeNote(null, "CHI")!, /Signed with CHI/);
});
