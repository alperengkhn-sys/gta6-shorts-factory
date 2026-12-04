import test from "node:test";
import assert from "node:assert/strict";
import { checkCurrentRenderRights } from "../src/render-rights-policy.mjs";

function check(row, attempt = 3, nowMs = Date.now(), requestedMax = row?.max_source_seconds,
               broadcasterId = row?.twitch_broadcaster_id) {
  return checkCurrentRenderRights(row, attempt, requestedMax, broadcasterId, nowMs);
}

const validSnapshot = {
  job_status: "processing",
  render_attempts: 3,
  source_platform: "twitch",
  relevance_status: "relevant",
  twitch_game_id: "gta6-game-id",
  twitch_broadcaster_id: "12345",
  small_creator_verified: 1,
  twitch_creator_followers: 42000,
  permission_status: "approved",
  youtube_allowed: 1,
  audio_rights_confirmed: 1,
  creator_permission_evidence: "Creator written reuse permission",
  audio_rights_evidence: "Audio and music rights confirmation",
  max_source_seconds: 80,
  permission_expires_at: "2099-01-01T00:00:00Z",
  game_rights_basis: "publisher_written_permission",
  game_rights_evidence_reference: "https://example.com/publisher-permission",
  noncommercial_use: 0,
};


test("blocks a render whose requested source duration exceeds the live permission", () => {
  assert.equal(check(validSnapshot, 3, Date.now(), 120).ok, false);
});

test("blocks a render if broadcaster identity no longer matches the rights record", () => {
  assert.equal(check(validSnapshot, 3, Date.now(), 80, "another-broadcaster").ok, false);
});

test("permits a current, rights-cleared render immediately before upload", () => {
  const result = check(validSnapshot, 3, Date.parse("2026-12-04T12:00:00Z"));
  assert.equal(result.ok, true);
  assert.equal(result.max_source_seconds, 80);
});

test("blocks a creator permission revoked during rendering", () => {
  const result = check(
    { ...validSnapshot, permission_status: "revoked", youtube_allowed: 0 },
    3,
  );
  assert.equal(result.ok, false);
  assert.match(result.reason, /permission/i);
});

test("blocks permission expiry during rendering", () => {
  const result = check(
    { ...validSnapshot, permission_expires_at: "2026-12-04T11:59:00Z" },
    3,
    Date.parse("2026-12-04T12:00:00Z"),
  );
  assert.equal(result.ok, false);
  assert.match(result.reason, /expired/i);
});

test("blocks stale attempts and jobs that are no longer processing", () => {
  assert.equal(check(validSnapshot, 2).ok, false);
  assert.equal(check({ ...validSnapshot, job_status: "failed" }, 3).ok, false);
});

test("blocks missing audio evidence and commercial use under noncommercial basis", () => {
  assert.equal(check({ ...validSnapshot, audio_rights_evidence: "" }, 3).ok, false);
  assert.equal(check({
    ...validSnapshot,
    game_rights_basis: "rockstar_noncommercial_guidelines",
    noncommercial_use: 0,
  }, 3).ok, false);
});

test("blocks a source that is no longer small or GTA VI verified", () => {
  assert.equal(check({ ...validSnapshot, twitch_creator_followers: 100001 }, 3).ok, false);
  assert.equal(check({ ...validSnapshot, twitch_creator_followers: null }, 3).ok, false);
  assert.equal(check({ ...validSnapshot, twitch_creator_followers: "" }, 3).ok, false);
  assert.equal(check({ ...validSnapshot, twitch_game_id: null }, 3).ok, false);
});
