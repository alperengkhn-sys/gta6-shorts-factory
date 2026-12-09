/**
 * Detect an explicit self-description in a Twitch channel bio.
 * This is a prioritization hint only, not identity verification. No inference is
 * made from a username, avatar, pronouns, or channel/game category.
 */
export function isSelfDeclaredWomanProfile(user) {
  const description = String(user?.description || "").replace(/\s+/g, " ").trim();
  if (!description) return false;
  const signals = [
    /\bI\s*(?:am|'m|’m)\s+(?:a\s+)?woman\b/i,
    /\bI\s*(?:am|'m|’m)\s+(?:a\s+)?female\s+(?:streamer|creator|gamer)\b/i,
    /\b(?:woman|female)\s+(?:Twitch\s+)?(?:streamer|gaming\s+creator|content\s+creator|gamer)\b/i,
    /\bproud(?:ly)?\s+(?:to\s+be\s+)?(?:a\s+)?woman\b/i,
    /\bwoman-owned\s+(?:channel|brand)\b/i
  ];
  return signals.some((pattern) => pattern.test(description));
}

/**
 * Source-backed discovery hints for women creators currently playing GTA VI.
 * This is not a trusted account list: every login is resolved against Twitch
 * Helix on every discovery cycle, and only clips carrying the exact GTA VI
 * game_id are considered. Renamed/deleted/unresolvable accounts are skipped.
 * Source: https://www.hercampus.com/culture/female-twitch-streamers-gta-6/
 */
export const SOURCED_GTA6_WOMAN_CHANNELS = Object.freeze([
  "extraemily",
  "loserfruit",
  "thebonnetsimmer",
  "missmikkaa",
  "jazzyguns",
  "vanillamace"
]);


// User-supplied channel and clip are discovery seeds, not proof of reuse rights.
// Discovery remains limited to clips Twitch identifies as Grand Theft Auto VI.
export const GTA6_DISCOVERY_CHANNEL_LOGINS = Object.freeze([
  "dinah",
  // Explicit GTA VI creator seeds; each still must pass the same live category,
  // follower, reach, creator-rights and audio/game-rights gates.
  "thebonnetsimmer",
  "missmikkaa",
  "jazzyguns",
  "vanillamace",
]);
export const GTA6_DISCOVERY_CLIP_IDS = Object.freeze([
  "AbstemiousDeafJuiceTheRinger-qBv9zaNh_YxP90Ku"
]);

// Keep the discovery pool away from the largest obvious GTA VI personalities.
// This is a conservative login blocklist, not a claim that every other creator
// is small or has granted reuse rights.
export const EXCLUDED_HIGH_PROFILE_GTA6_LOGINS = Object.freeze([
  "xqc",
  "kaicenat",
  "ishowspeed",
  "caseoh_",
  "jynxzi",
  "ohnepixel",
  "extraemily",
  "loserfruit",
  "lacy",
  "stableronaldo",
  "jasontheween",
  "marlon",
  "nickeh30",
  "dansgaming",
  "zackrawrr",
  "avoidingthepuddle",
  "swagg",
  "2xrakai"
]);
const EXCLUDED_HIGH_PROFILE_SET = new Set(
  EXCLUDED_HIGH_PROFILE_GTA6_LOGINS.map((login) => login.toLowerCase())
);

export const MAX_DISCOVERY_CLIP_VIEWS = 15000;
export const MAX_SMALL_CREATOR_FOLLOWERS = 100000;
export const MAX_SMALL_CREATOR_LIVE_VIEWERS = 750;
// The discovery pass uses the global game clips feed instead of channel search.
// Eight 100-item pages + one profile batch + one live-stream batch + twelve
// follower-total checks + the fixed reserve stay within the 40-request budget.
export const MAX_DISCOVERY_EXTERNAL_REQUEST_BUDGET = 40;
export const DISCOVERY_FIXED_EXTERNAL_REQUEST_RESERVE = 16;
export const MAX_DISCOVERY_GAME_CLIP_PAGES = 8;
export const MAX_DISCOVERY_BROADCASTER_LOOKUPS = 100;
export const MAX_SMALL_CREATOR_PROFILE_CHECKS = 12;
export const MAX_SMALL_CREATOR_CLIP_FETCHES = 12;
export const MAX_CLIPS_PER_SMALL_CREATOR_PER_CYCLE = 2;

export function isExcludedHighProfileGta6Channel(login) {
  return EXCLUDED_HIGH_PROFILE_SET.has(String(login || "").trim().toLowerCase());
}

export function isSmallCreatorProfile(profile, followerCount) {
  const login = String(profile?.login || "").trim();
  const broadcasterType = String(profile?.broadcaster_type ?? "").trim().toLowerCase();
  if (followerCount === null || followerCount === undefined || followerCount === "") return false;
  const followers = Number(followerCount);
  if (!profile?.id || !login) return false;
  if (broadcasterType !== "" && broadcasterType !== "affiliate") return false;
  return Number.isFinite(followers)
    && followers >= 0
    && followers <= MAX_SMALL_CREATOR_FOLLOWERS;
}

export function isWithinDiscoveryReachLimit(clip) {
  const views = Number(clip?.view_count);
  return Number.isFinite(views)
    && views >= 0
    && views <= MAX_DISCOVERY_CLIP_VIEWS;
}


export function isSmallCreatorLiveChannel(channel, expectedGameId) {
  if (!channel) return false;
  const gameId = String(channel.game_id || "").trim();
  if (channel.viewer_count === null || channel.viewer_count === undefined || channel.viewer_count === "") return false;
  const viewerCount = Number(channel.viewer_count);
  return !!gameId
    && (!expectedGameId || gameId === String(expectedGameId))
    && channel.is_live === true
    && Number.isFinite(viewerCount)
    && viewerCount >= 0
    && viewerCount <= MAX_SMALL_CREATOR_LIVE_VIEWERS;
}


/**
 * Validate a clip from Twitch's global Get Clips(game_id=...) feed.
 * A broadcaster does not need to be live when discovery runs: the clip itself
 * must be recent, belong to the exact GTA VI game ID, and pass reach/duration caps.
 */
export function isEligibleRecentGameClip(clip, gameId, startedAtMs, endedAtMs) {
  if (!clip?.id || !clip?.broadcaster_id) return false;
  if (String(clip.game_id || "") !== String(gameId || "")) return false;
  if (!isWithinDiscoveryReachLimit(clip)) return false;
  const duration = Number(clip.duration);
  if (!Number.isFinite(duration) || duration < 25 || duration > 175) return false;
  const createdAt = Date.parse(String(clip.created_at || ""));
  if (!Number.isFinite(createdAt)) return false;
  if (Number.isFinite(startedAtMs) && createdAt < startedAtMs) return false;
  if (Number.isFinite(endedAtMs) && createdAt > endedAtMs) return false;
  return true;
}
