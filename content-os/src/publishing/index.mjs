import { publishYouTube } from "./youtube.mjs";
import { publishInstagram } from "./instagram.mjs";
import { publishTikTok } from "./tiktok.mjs";

export async function publishToPlatform(platform, payload, env = process.env) {
  if (platform === "youtube") return publishYouTube(payload);
  if (platform === "instagram") return publishInstagram(payload);
  if (platform === "tiktok") {
    return publishTikTok({
      ...payload,
      appAudited: String(env.TIKTOK_APP_AUDITED || "false").toLowerCase() === "true"
    });
  }
  throw new Error("Publisher is not available in this release: " + platform);
}
