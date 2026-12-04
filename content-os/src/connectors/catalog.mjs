export const SOURCE_CONNECTORS = Object.freeze([
  { id: "twitch", label: "Twitch", kind: "oauth", features: ["twitch"], mode: "clips_and_vods", status: "adapter" },
  { id: "youtube", label: "YouTube", kind: "oauth", features: ["youtube_source"], mode: "videos_and_playlists", status: "adapter" },
  { id: "kick", label: "Kick", kind: "oauth_or_api", features: ["kick"], mode: "channel_content", status: "catalog" },
  { id: "rss", label: "RSS / Podcast", kind: "feed_url", features: ["rss"], mode: "feed_items", status: "adapter" },
  { id: "http_json", label: "Custom REST API", kind: "custom", features: ["custom_api"], mode: "json_items", status: "adapter" },
  { id: "google_drive", label: "Google Drive", kind: "oauth", features: ["drive"], mode: "owned_files", status: "catalog" },
  { id: "dropbox", label: "Dropbox", kind: "oauth", features: ["dropbox"], mode: "owned_files", status: "catalog" },
  { id: "local_upload", label: "Local MP4 / MOV", kind: "upload", features: ["source_connectors"], mode: "manual_import", status: "adapter" }
]);

export const SOURCE_STATUS = Object.freeze({
  adapter: "Available in this build",
  catalog: "Connector contract registered; OAuth adapter is not shipped yet"
});

export function getSourceConnector(id) {
  return SOURCE_CONNECTORS.find(item => item.id === id) || null;
}

export const SOURCE_ITEM_FIELDS = Object.freeze({
  externalId: "Stable provider ID; used for duplicate prevention",
  title: "Source title",
  description: "Original provider description",
  sourceUrl: "Canonical source page URL",
  mediaUrl: "Direct media URL or provider-resolved download URL",
  creatorName: "Source owner/channel",
  publishedAt: "Provider timestamp",
  rightsStatus: "must be cleared before render or publish",
  rightsEvidence: "URL/reference to permission or source ownership record"
});
