import test from "node:test";
import assert from "node:assert/strict";
import { checkCurrentRenderRights } from "../src/render-rights-policy.mjs";

function check(row, attempt = 3, requestedMax = 72, broadcasterId = row?.twitch_broadcaster_id) {
  return checkCurrentRenderRights(row, attempt, requestedMax, broadcasterId);
}

const validSource = {
  job_status: "processing", render_attempts: 3, source_platform: "twitch",
  relevance_status: "relevant", twitch_game_id: "gta6-game-id",
  twitch_broadcaster_id: "12345", twitch_clip_duration: 72,
  small_creator_verified: 1, twitch_creator_followers: 42000,
};

test("allows a GTA VI small creator without any per-streamer approval record", () => {
  const result = check(validSource);
  assert.equal(result.ok, true);
  assert.equal(result.max_source_seconds, 72);
  assert.equal(result.source_policy, "verified-gta-vi-small-creator");
});

test("does not require creator permission, audio evidence or game-rights form fields", () => {
  assert.equal(check(validSource).ok, true);
});

test("blocks stale render attempts and jobs that are no longer processing", () => {
  assert.equal(check(validSource, 2).ok, false);
  assert.equal(check({ ...validSource, job_status: "failed" }).ok, false);
});

test("blocks non-Twitch, unverified-GTA-VI or missing-broadcaster sources", () => {
  assert.equal(check({ ...validSource, source_platform: "youtube" }).ok, false);
  assert.equal(check({ ...validSource, relevance_status: "unknown" }).ok, false);
  assert.equal(check({ ...validSource, twitch_game_id: null }).ok, false);
  assert.equal(check({ ...validSource, twitch_broadcaster_id: "" }).ok, false);
});

test("blocks unverified, unknown or over-limit follower totals", () => {
  assert.equal(check({ ...validSource, small_creator_verified: 0 }).ok, false);
  assert.equal(check({ ...validSource, twitch_creator_followers: null }).ok, false);
  assert.equal(check({ ...validSource, twitch_creator_followers: "" }).ok, false);
  assert.equal(check({ ...validSource, twitch_creator_followers: 100001 }).ok, false);
});

test("blocks broadcaster identity changes during rendering", () => {
  assert.equal(check(validSource, 3, 72, "another-broadcaster").ok, false);
});

test("caps focused renders at 80 seconds and never exceeds source duration", () => {
  assert.equal(check(validSource, 3, 81).ok, false);
  assert.equal(check(validSource, 3, 73).ok, false);
  assert.equal(check({ ...validSource, twitch_clip_duration: 24 }, 3, 24).ok, false);
  assert.equal(check(validSource, 3, 24).ok, false);
});
