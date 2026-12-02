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
export const GTA6_DISCOVERY_CHANNEL_LOGINS = Object.freeze(["dinah"]);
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

export const MAX_DISCOVERY_CLIP_VIEWS = 30000;

export function isExcludedHighProfileGta6Channel(login) {
  return EXCLUDED_HIGH_PROFILE_SET.has(String(login || "").trim().toLowerCase());
}

export function isWithinDiscoveryReachLimit(clip) {
  if (GTA6_DISCOVERY_CLIP_IDS.includes(String(clip?.id || ""))) return true;
  const views = Number(clip?.view_count);
  return !Number.isFinite(views) || views <= MAX_DISCOVERY_CLIP_VIEWS;
}
