import { fetchHttpJson } from "./http-json.mjs";
import { fetchRssItems } from "./rss.mjs";
import { fetchTwitchClips } from "./twitch.mjs";
import { fetchYouTubePlaylist } from "./youtube.mjs";

export async function discoverWithConnector(connector, credentials) {
  const config = connector.config || {};
  switch (connector.type) {
    case "rss": return fetchRssItems(config.feed_url);
    case "http_json": return fetchHttpJson(config, credentials.api_secret);
    case "twitch": return fetchTwitchClips(config, credentials);
    case "youtube": return fetchYouTubePlaylist(config, credentials);
    case "local_upload": return [];
    default: throw new Error("This connector type is registered but its provider adapter is not available in this release: " + connector.type);
  }
}
