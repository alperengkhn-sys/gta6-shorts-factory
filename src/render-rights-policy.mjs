const MAX_SMALL_CREATOR_FOLLOWERS = 100000;

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Re-check the live D1 permission snapshot immediately before a public upload.
 * The signed dispatch attestation protects the payload; this policy protects
 * against permission revocation, expiry, or rights-evidence changes in flight.
 */
export function checkCurrentRenderRights(
  row,
  expectedAttempt,
  expectedMaxSourceSeconds,
  expectedBroadcasterId,
  nowMs = Date.now(),
) {
  if (!row) return { ok: false, reason: "Render job or source record no longer exists." };
  if (String(row.job_status || "") !== "processing") {
    return { ok: false, reason: "Render job is no longer active; public upload is blocked." };
  }
  if (!Number.isInteger(Number(expectedAttempt))
      || Number(expectedAttempt) !== Number(row.render_attempts)) {
    return { ok: false, reason: "Render attempt is stale; public upload is blocked." };
  }
  if (String(row.source_platform || "") !== "twitch"
      || String(row.relevance_status || "") !== "relevant"
      || !hasText(String(row.twitch_game_id || ""))
      || !hasText(String(row.twitch_broadcaster_id || ""))) {
    return { ok: false, reason: "Source is no longer verified as a GTA VI Twitch clip." };
  }
  if (Number(row.small_creator_verified) !== 1
      || row.twitch_creator_followers === null
      || row.twitch_creator_followers === undefined
      || String(row.twitch_creator_followers).trim() === ""
      || !Number.isFinite(Number(row.twitch_creator_followers))
      || Number(row.twitch_creator_followers) < 0
      || Number(row.twitch_creator_followers) > MAX_SMALL_CREATOR_FOLLOWERS) {
    return { ok: false, reason: "Source no longer passes the small-creator eligibility policy." };
  }
  const approvedMax = Number(row.max_source_seconds);
  const requestedMax = Number(expectedMaxSourceSeconds);
  if (String(row.permission_status || "") !== "approved"
      || Number(row.youtube_allowed) !== 1
      || Number(row.audio_rights_confirmed) !== 1
      || !hasText(row.creator_permission_evidence)
      || !hasText(row.audio_rights_evidence)
      || !Number.isFinite(approvedMax)
      || approvedMax < 45
      || approvedMax > 175
      || !Number.isFinite(requestedMax)
      || requestedMax < 25
      || requestedMax > 175
      || requestedMax > approvedMax
      || String(expectedBroadcasterId || "") !== String(row.twitch_broadcaster_id || "")) {
    return { ok: false, reason: "Creator reuse, audio/music permission, broadcaster identity, or approved source-duration limit no longer matches." };
  }

  const basis = String(row.game_rights_basis || "");
  if (basis === "publisher_written_permission") {
    if (!hasText(row.game_rights_evidence_reference)) {
      return { ok: false, reason: "Publisher written game-footage permission evidence is missing." };
    }
  } else if (basis === "rockstar_noncommercial_guidelines") {
    if (Number(row.noncommercial_use) !== 1) {
      return { ok: false, reason: "Rockstar fan-use basis is not recorded as non-commercial." };
    }
  } else {
    return { ok: false, reason: "A valid GTA VI game-footage rights basis is not recorded." };
  }

  if (row.permission_expires_at) {
    const expiry = Date.parse(String(row.permission_expires_at));
    if (!Number.isFinite(expiry) || expiry <= Number(nowMs)) {
      return { ok: false, reason: "Creator permission has expired or has an invalid expiry date." };
    }
  }

  return {
    ok: true,
    broadcaster_id: String(row.twitch_broadcaster_id),
    max_source_seconds: Number(row.max_source_seconds),
    game_rights_basis: basis,
  };
}
