import { assertPublicHttpsUrl } from "../security.mjs";

export async function fetchYouTubePlaylist(config, credentials, fetchImpl = fetch) {
  const apiKey = String(credentials.api_key || "");
  const playlistId = String(config.playlist_id || "");
  if (!apiKey || !playlistId) throw new Error("YouTube source requires an API key and playlist ID.");
  const url = await assertPublicHttpsUrl("https://www.googleapis.com/youtube/v3/playlistItems?" + new URLSearchParams({
    part: "snippet,contentDetails", playlistId, maxResults: String(Math.min(50, Math.max(1, Number(config.limit) || 50))), key: apiKey
  }));
  const response = await fetchImpl(url, { redirect: "manual", signal: AbortSignal.timeout(20000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("YouTube playlist request failed with HTTP " + response.status + ".");
  return (data.items || []).map(item => {
    const snippet = item.snippet || {};
    const videoId = String(item.contentDetails?.videoId || "");
    return {
      externalId: videoId || String(item.id),
      provider: "youtube",
      title: String(snippet.title || "YouTube video"),
      description: String(snippet.description || "").slice(0, 4000),
      sourceUrl: videoId ? "https://www.youtube.com/watch?v=" + encodeURIComponent(videoId) : "",
      mediaUrl: "",
      creatorName: String(snippet.videoOwnerChannelTitle || ""),
      publishedAt: item.contentDetails?.videoPublishedAt || snippet.publishedAt || null,
      metadata: { channelId: snippet.videoOwnerChannelId || null, playlistId }
    };
  }).filter(item => item.sourceUrl);
}
