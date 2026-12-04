import { assertPublicHttpsUrl } from "../security.mjs";

export async function fetchTwitchClips(config, credentials, fetchImpl = fetch) {
  const clientId = String(credentials.client_id || "");
  const clientSecret = String(credentials.client_secret || "");
  const broadcasterId = String(config.broadcaster_id || "");
  if (!clientId || !clientSecret || !/^\d+$/.test(broadcasterId)) {
    throw new Error("Twitch requires Client ID, Client Secret and a numeric broadcaster ID.");
  }
  const tokenResponse = await fetchImpl("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: "client_credentials" }),
    signal: AbortSignal.timeout(15000)
  });
  const tokenData = await tokenResponse.json();
  if (!tokenResponse.ok || !tokenData.access_token) throw new Error("Twitch app-token request failed.");
  const query = new URLSearchParams({ broadcaster_id: broadcasterId, first: String(Math.min(100, Math.max(1, Number(config.limit) || 50))) });
  if (config.started_at) query.set("started_at", String(config.started_at));
  if (config.ended_at) query.set("ended_at", String(config.ended_at));
  const endpoint = await assertPublicHttpsUrl("https://api.twitch.tv/helix/clips?" + query);
  const response = await fetchImpl(endpoint, {
    headers: { "Client-Id": clientId, Authorization: "Bearer " + tokenData.access_token, Accept: "application/json" },
    redirect: "manual", signal: AbortSignal.timeout(20000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Twitch clips request failed with HTTP " + response.status + ".");
  return (data.data || []).map(clip => ({
    externalId: String(clip.id),
    provider: "twitch",
    title: String(clip.title || "Twitch clip"),
    description: "",
    sourceUrl: String(clip.url || ""),
    mediaUrl: String(clip.thumbnail_url || ""),
    creatorName: String(clip.broadcaster_name || ""),
    publishedAt: clip.created_at || null,
    durationSeconds: Number(clip.duration || 0),
    metadata: { viewCount: Number(clip.view_count || 0), language: clip.language || null, gameId: clip.game_id || null }
  }));
}
