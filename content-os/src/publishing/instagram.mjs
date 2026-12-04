async function api(url, token, method = "GET", form = null, fetchImpl = fetch) {
  const response = await fetchImpl(url, {
    method,
    headers: form ? { Authorization: "Bearer " + token, "Content-Type": "application/x-www-form-urlencoded" } : { Authorization: "Bearer " + token },
    body: form ? new URLSearchParams(form) : undefined,
    signal: AbortSignal.timeout(60000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error("Instagram API error: " + (data.error?.message || response.status));
  return data;
}

export async function publishInstagram({ videoUrl, caption, credentials, fetchImpl = fetch }) {
  if (!videoUrl || !videoUrl.startsWith("https://")) throw new Error("Instagram publishing requires a public HTTPS video URL.");
  const version = String(credentials.api_version || "");
  const userId = String(credentials.user_id || "");
  const token = String(credentials.access_token || "");
  if (!/^v\d+\.\d+$/.test(version) || !userId || !token) throw new Error("Instagram user ID, access token and Graph API version are required.");
  const host = credentials.login_type === "facebook_login" ? "graph.facebook.com" : "graph.instagram.com";
  if (credentials.login_type && !["instagram_login","facebook_login"].includes(credentials.login_type)) throw new Error("Instagram login_type must be instagram_login or facebook_login.");
  const base = "https://" + host + "/" + version;
  const created = await api(base + "/" + encodeURIComponent(userId) + "/media", token, "POST", {
    media_type: "REELS", video_url: videoUrl, caption: String(caption || "").slice(0, 2200), share_to_feed: "true"
  }, fetchImpl);
  if (!created.id) throw new Error("Instagram did not return a Reel container ID.");
  let finished = false;
  for (let i = 0; i < 40; i++) {
    const state = await api(base + "/" + encodeURIComponent(created.id) + "?fields=status_code,status", token, "GET", null, fetchImpl);
    if (state.status_code === "FINISHED") { finished = true; break; }
    if (["ERROR", "EXPIRED"].includes(state.status_code)) throw new Error("Instagram Reel processing failed.");
    await new Promise(resolve => setTimeout(resolve, 15000));
  }
  if (!finished) throw new Error("Instagram Reel processing timed out.");
  const result = await api(base + "/" + encodeURIComponent(userId) + "/media_publish", token, "POST", { creation_id: created.id }, fetchImpl);
  if (!result.id) throw new Error("Instagram did not confirm the published Reel ID.");
  return { platform: "instagram", externalId: result.id, url: "https://www.instagram.com/reel/" + result.id + "/", status: "published" };
}
