import test from "node:test";
import assert from "node:assert/strict";
import { scoreClip } from "../src/clip-scoring.mjs";

test("ranks a clearly described GTA VI action moment above generic gameplay", () => {
  const action = scoreClip("GTA 6 police chase ends in a crash on Vice City streets", 1800, 34);
  const generic = scoreClip("GTA 6 gameplay clip", 1800, 34);
  assert.ok(action.score > generic.score);
  assert.ok(action.hook_score > 0);
});

test("adult and sexualized title signals are penalized, never rewarded", () => {
  const action = scoreClip("GTA 6 police chase goes wrong", 1200, 35);
  const mature = scoreClip("GTA 6 strip club adult scene goes wild", 1200, 35);
  assert.ok(action.score > mature.score);
  assert.match(mature.score_reason, /adult-content risk penalty/);
});

test("prefers the requested 50–80 second Shorts range while retaining shorter fallbacks", () => {
  const target = scoreClip("GTA 6 police chase turns into a crash", 1000, 65);
  const shorter = scoreClip("GTA 6 police chase turns into a crash", 1000, 35);
  const tooLong = scoreClip("GTA 6 police chase turns into a crash", 1000, 110);
  assert.ok(target.score > shorter.score);
  assert.ok(shorter.score > tooLong.score);
});

test("does not grant event points for the game name or gameplay word alone", () => {
  const generic = scoreClip("GTA 6 gameplay moment", 0, 35);
  assert.equal(generic.hook_score, 0);
  assert.equal(generic.score, 32);
});
