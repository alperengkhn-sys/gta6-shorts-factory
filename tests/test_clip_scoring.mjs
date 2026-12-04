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
  assert.equal(generic.score, 28);
});


test("ranks event-led clips above low-view generic clips for each creator", async () => {
  const { rankCreatorClips } = await import("../src/clip-scoring.mjs");
  const clips = [
    { id: "low", title: "GTA 6 gameplay clip", view_count: 40, duration: 55, created_at: "2026-12-04T10:00:00Z" },
    { id: "event", title: "Police chase ends in a crash on Vice City streets", view_count: 650, duration: 42, created_at: "2026-12-03T10:00:00Z" },
    { id: "generic", title: "Random GTA 6 gameplay moment", view_count: 12000, duration: 58, created_at: "2026-12-04T11:00:00Z" },
  ];
  const ranked = rankCreatorClips(clips);
  assert.equal(ranked[0].id, "event");
  assert.equal(ranked.length, 3);
  assert.equal(rankCreatorClips(clips)[0].id, "event");
});

test("uses recent clip date and stable ID only to break equal editorial scores", async () => {
  const { rankCreatorClips } = await import("../src/clip-scoring.mjs");
  const clips = [
    { id: "older", title: "Police chase ends in Vice City", view_count: 1000, duration: 55, created_at: "2026-12-02T10:00:00Z" },
    { id: "newer", title: "Police chase ends in Vice City", view_count: 1000, duration: 55, created_at: "2026-12-04T10:00:00Z" },
  ];
  assert.equal(rankCreatorClips(clips)[0].id, "newer");
});
