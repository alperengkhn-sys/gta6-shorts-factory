const EVENT_GROUPS = [
  { name: "police_chase", pattern: /\b(police|cop|cops|pursuit|chase|wanted|escape|getaway|arrest)\b/i },
  { name: "vehicle_action", pattern: /\b(crash|collision|drift|race|racing|road rage|car flip|vehicle physics|ragdoll)\b/i },
  { name: "combat", pattern: /\b(fight|fighting|shootout|gunfight|combat|ambush|explosion|heist|robbery)\b/i },
  { name: "comedy", pattern: /\b(funny|hilarious|funniest|fail|fails|embarrassing|unexpected reaction|npc reaction)\b/i },
  { name: "discovery", pattern: /\b(hidden detail|easter egg|secret|discovery|glitch|bug|rare detail|new feature)\b/i },
  { name: "story", pattern: /\b(mission|mission fail|story moment|character reveal|lucia|jason|npc encounter)\b/i },
];

const MATURE_RISK = /\b(nsfw|not safe for work|stripper|strip club|stripclub|porn|sex|sexual|nude|naked|underwear|lingerie|pegging|stepbro|gone wild|bikini|pole dance|adult scene)\b/i;
const MUNDANE = /\b(just running|running around|walking around|random driving|driving around|nothing happens|testing graphics|standing around|waiting in lobby)\b/i;
const GENERIC = /^(?:(?:gta\s*(?:vi|6)|grand theft auto\s*(?:vi|6))\s*[:|—-]?\s*)?(?:gameplay(?: moment)?|clip|highlight|moment|stream clip|gaming clip|random gameplay|reaction)$/i;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Rank GTA VI source clips by an event-led title, early Shorts duration and
 * modest real Twitch traction. Adult/sexual wording is a risk penalty, never
 * a positive discovery signal. This is a source-ranking heuristic, not a
 * prediction of YouTube recommendation performance.
 */
export function scoreClip(title, views, duration) {
  const text = String(title || "").replace(/\s+/g, " ").trim();
  const normalized = text.toLowerCase();
  const viewCount = Math.max(0, Number(views) || 0);
  const seconds = Math.max(0, Number(duration) || 0);
  const matchedGroups = EVENT_GROUPS.filter((group) => group.pattern.test(normalized));
  const eventScore = Math.min(36, matchedGroups.length * 18);
  const words = normalized.match(/[a-z0-9]{2,}/g) || [];
  const specificityScore = words.length >= 5 ? 10 : words.length >= 3 ? 6 : 0;
  const viewScore = viewCount >= 10000 ? 10
    : viewCount >= 3000 ? 8
      : viewCount >= 1000 ? 6
        : viewCount >= 250 ? 4 : 2;
  const durationScore = seconds >= 50 && seconds <= 80 ? 22
    : seconds >= 35 && seconds < 50 ? 18
      : seconds >= 25 && seconds < 35 ? 14
        : seconds > 80 && seconds <= 100 ? 12
          : seconds > 100 && seconds <= 120 ? 6 : 0;
  const genericPenalty = !text || GENERIC.test(text) ? 18 : 0;
  const mundanePenalty = MUNDANE.test(normalized) ? 20 : 0;
  const maturePenalty = MATURE_RISK.test(normalized) ? 40 : 0;
  const relevance = 20;
  const score = clamp(
    relevance + eventScore + specificityScore + viewScore + durationScore
      - genericPenalty - mundanePenalty - maturePenalty,
    0,
    100,
  );
  return {
    score,
    relevance_score: relevance,
    hook_score: eventScore,
    format_score: clamp(specificityScore + durationScore + viewScore, 0, 42),
    score_reason: [
      matchedGroups.length ? matchedGroups.map((group) => group.name).join(", ") : "no clear event in source title",
      seconds >= 50 && seconds <= 80 ? "50–80 second format preferred" : "duration fit",
      maturePenalty ? "adult-content risk penalty" : "no adult-title penalty",
      "Twitch title/view heuristic only; final footage review remains required",
    ].join("; "),
  };
}


/**
 * Order an individual creator's candidate clips by editorial opportunity,
 * not by the lowest raw view count. Stable recency/ID tie-breakers make the
 * discovery result deterministic while preserving a per-creator diversity cap.
 */
export function rankCreatorClips(clips) {
  return [...(Array.isArray(clips) ? clips : [])].sort((a, b) => {
    const scoreA = scoreClip(a?.title, a?.view_count, a?.duration).score;
    const scoreB = scoreClip(b?.title, b?.view_count, b?.duration).score;
    if (scoreA !== scoreB) return scoreB - scoreA;

    const createdA = Date.parse(String(a?.created_at || "")) || 0;
    const createdB = Date.parse(String(b?.created_at || "")) || 0;
    if (createdA !== createdB) return createdB - createdA;
    return String(a?.id || "").localeCompare(String(b?.id || ""));
  });
}

