const API = "https://open.tiktokapis.com/v2";

async function tiktokRequest(path, token, payload, fetchImpl) {
  const response = await fetchImpl(API + path, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify(payload || {}),
    signal: AbortSignal.timeout(60000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || (data.error && data.error.code !== "ok")) {
    throw new Error("TikTok API error: " + (data.error?.message || response.status));
  }
  return data.data || {};
}

export async function queryTikTokCreator(credentials, fetchImpl = fetch) {
  const token = String(credentials.access_token || "");
  if (!token) throw new Error("TikTok access token is required.");
  return tiktokRequest("/post/publish/creator_info/query/", token, {}, fetchImpl);
}

export async function publishTikTok({ videoUrl, title, privacyLevel, userConsent, tiktokOriginalContentConfirmed, isAigc = false, credentials, appAudited = false, fetchImpl = fetch }) {
  if (userConsent !== true) throw new Error("TikTok publishing requires explicit user consent for this video.");
  if (tiktokOriginalContentConfirmed !== true) throw new Error("TikTok publishing requires confirmation that this is original content you created or content you are explicitly licensed to publish under TikTok rules.");
  if (!videoUrl || !videoUrl.startsWith("https://")) throw new Error("TikTok URL publishing requires a public HTTPS video URL.");
  if (!credentials.verified_url_prefix || !videoUrl.startsWith(credentials.verified_url_prefix)) {
    throw new Error("The media URL must be under the domain or URL prefix verified in the TikTok developer app.");
  }
  const creator = await queryTikTokCreator(credentials, fetchImpl);
  const options = Array.isArray(creator.privacy_level_options) ? creator.privacy_level_options : [];
  const chosen = String(privacyLevel || "");
  if (!options.includes(chosen)) throw new Error("Choose a privacy level returned by TikTok creator_info/query.");
  if (!appAudited && chosen !== "SELF_ONLY") {
    throw new Error("This TikTok app is not audited; public direct posting is blocked until TikTok completes app audit.");
  }
  const payload = {
    post_info: {
      title: String(title || "").slice(0, 2200),
      privacy_level: chosen,
      disable_duet: true,
      disable_comment: false,
      disable_stitch: true,
      is_aigc: Boolean(isAigc)
    },
    source_info: { source: "PULL_FROM_URL", video_url: videoUrl }
  };
  const result = await tiktokRequest("/post/publish/video/init/", credentials.access_token, payload, fetchImpl);
  if (!result.publish_id) throw new Error("TikTok did not return a publish ID.");
  return { platform: "tiktok", externalId: result.publish_id, url: "", status: "processing", privacyLevel: chosen };
}

export async function fetchTikTokPostStatus(credentials, publishId, fetchImpl = fetch) {
  if (!publishId) throw new Error("TikTok publish ID is required for status checks.");
  const result = await tiktokRequest("/post/publish/status/fetch/",credentials.access_token,{publish_id:String(publishId)},fetchImpl);
  const status = String(result.status || "UNKNOWN").toUpperCase();
  const postIds = Array.isArray(result.publicaly_available_post_id)
    ? result.publicaly_available_post_id
    : Array.isArray(result.publicly_available_post_id) ? result.publicly_available_post_id : [];
  return {
    status,
    failReason:String(result.fail_reason || ""),
    postIds:postIds.map(String),
    uploadedBytes:Number(result.uploaded_bytes || 0),
    downloadedBytes:Number(result.downloaded_bytes || 0)
  };
}
