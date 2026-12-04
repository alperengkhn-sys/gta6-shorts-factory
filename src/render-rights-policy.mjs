const MAX_SMALL_CREATOR_FOLLOWERS = 100000;
const MAX_SOURCE_SECONDS = 80;

function failure(reason) {
  return { ok: false, reason };
}

/**
 * Final source-integrity check before a public upload.
 * No per-streamer permission form, evidence URL or manual approval is required.
 */
export function checkCurrentRenderRights(row, expectedAttempt, requestedMaxSourceSeconds, expectedBroadcasterId) {
  if (!row) return failure("Render job or GTA VI source no longer exists.");
  if (String(row.job_status || "") !== "processing") return failure("Render job is no longer active; upload is blocked.");
  if (!Number.isInteger(Number(expectedAttempt)) || Number(expectedAttempt) !== Number(row.render_attempts)) {
    return failure("Render attempt is stale; upload is blocked.");
  }
  if (String(row.source_platform || "") !== "twitch" || String(row.relevance_status || "") !== "relevant"
      || !String(row.twitch_game_id || "").trim() || !String(row.twitch_broadcaster_id || "").trim()) {
    return failure("Source is not a verified GTA VI Twitch clip.");
  }
  const followers = row.twitch_creator_followers;
  if (Number(row.small_creator_verified) !== 1 || followers === null || followers === undefined
      || String(followers).trim() === "" || !Number.isFinite(Number(followers))
      || Number(followers) < 0 || Number(followers) > MAX_SMALL_CREATOR_FOLLOWERS) {
    return failure("Source does not pass the verified small-creator follower limit.");
  }
  if (String(expectedBroadcasterId || "") !== String(row.twitch_broadcaster_id || "")) {
    return failure("Broadcaster identity changed during rendering; upload is blocked.");
  }
  const sourceDuration = Number(row.twitch_clip_duration);
  const requestedMax = Number(requestedMaxSourceSeconds);
  if (!Number.isFinite(sourceDuration) || sourceDuration < 25 || !Number.isFinite(requestedMax)
      || requestedMax < 25 || requestedMax > MAX_SOURCE_SECONDS || requestedMax > sourceDuration) {
    return failure("Render duration must be 25–80 seconds and cannot exceed the source clip.");
  }
  return {
    ok: true,
    broadcaster_id: String(row.twitch_broadcaster_id),
    max_source_seconds: requestedMax,
    source_policy: "verified-gta-vi-small-creator",
  };
}
