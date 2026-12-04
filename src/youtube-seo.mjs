const BASE_TAGS = [
  "GTA 6", "GTA VI", "Grand Theft Auto VI", "GTA 6 gameplay",
];

const NON_ENGLISH_TITLE_MARKERS = new Set([
  "el", "la", "los", "las", "del", "que", "una", "uno", "por", "para", "con", "pero", "como", "en", "jugador", "jugadores", "persecucion", "persecución", "policia", "policía", "policial", "coches", "coche", "increible", "increíble", "gracioso", "graciosa", "mira",
  "os", "as", "dos", "das", "uma", "uns", "umas", "nao", "não", "voce", "você", "carro", "carros", "engracado", "engraçado",
  "der", "die", "das", "den", "dem", "des", "ein", "eine", "einer", "und", "oder", "mit", "auf", "zu", "ist", "im", "am", "von", "fur", "für", "beim", "rein", "leute", "fallen", "polizei", "verfolgungsjagd", "unfall", "unglaublich",
  "le", "les", "des", "du", "et", "dans", "avec", "pour", "une", "sur", "pas", "qui", "voiture", "voitures", "poursuite", "incroyable", "joueur",
  "il", "lo", "gli", "di", "della", "che", "per", "nel", "nella", "inseguimento", "macchina", "macchine", "giocatore", "incredibile",
  "ve", "bir", "bu", "şu", "için", "cok", "çok", "gibi", "oyuncu", "araba", "polis", "kaza", "inanilmaz", "inanılmaz", "komik", "kovalamaca",
  "isso", "loucura", "foi", "essa", "aqui", "deja", "déjà", "est", "accro", "lanzamiento", "oficial", "extensible",
  "ohne", "kein", "keine", "keinen", "verprügelt", "verpruegelt", "maximaler", "qualität", "qualitat",
]);

const NON_ENGLISH_STRONG_MARKERS = new Set([
  "persecucion", "persecución", "policia", "policía", "policial", "increible", "increíble", "gracioso",
  "perseguicao", "perseguição", "carro", "incrivel", "incrível", "verfolgungsjagd", "polizei",
  "unglaublich", "poursuite", "voiture", "incrediblement", "inseguimento", "giocatore",
  "kovalamaca", "inanilmaz", "inanılmaz", "isso", "loucura", "foi", "essa", "aqui", "accro",
  "lanzamiento", "extensible", "ohne", "kein", "verprügelt", "verpruegelt", "maximaler", "qualität", "qualitat",
]);

const HIGH_RISK_TOPIC_PATTERNS = [
  /ending|final ending|story ending|plot twist|story spoiler|spoiler/i,
  /leak(?:ed)?|pre[- ]release|early access footage/i,
  /full movie|movie scene|tv show|television show|silent movie|music video/i,
  /cutscene compilation|isolated cutscene|cinematic compilation|game trailer/i,
  /\bnsfw\b|not safe for work|\bnude\b|\bnaked\b|\bporn\b|\bpegging\b|\bsex(?:ual)?\b|\bbricked up\b|\bstepbro\b|\bslut\b|\bstripper\b|\bgone wild\b|\bass\b/i,
  /\bclipped with\b|twitch-tools\.panda-core/i,
];

const TOPIC_RULES = [
  { test: /\bpolice|cop|cops|officer|wanted level|sheriff\b/i, tag: "GTA 6 police", hashtag: "#GTA6Police" },
  { test: /\b(?:police|cop|cops|officer)\s+(?:car\s+)?chase\b|\bpolice pursuit\b|\bpursuit by police\b/i, tag: "GTA 6 police chase", hashtag: "#GTA6Police" },
  { test: /\bcar|cars|vehicle|truck|motorcycle|bike|driving|barrel roll|crash\b/i, tag: "GTA 6 cars", hashtag: "#GTA6Cars" },
  { test: /\brelationship|dating|romance|girlfriend|boyfriend\b/i, tag: "GTA 6 relationships", hashtag: "#GTA6Story" },
  { test: /\bjason|lucia|character\b/i, tag: "GTA 6 characters", hashtag: "#GTA6Characters" },
  { test: /\bfight|brawl|punch|combat|shootout\b/i, tag: "GTA 6 fights", hashtag: "#GTA6Combat" },
  { test: /\bfunny|hilarious|fails?|stupid|silly\b/i, tag: "GTA 6 funny moments", hashtag: "#GTA6Funny" },
  { test: /\bsecret|hidden|easter egg|detail\b/i, tag: "GTA 6 secrets", hashtag: "#GTA6Secrets" },
];

function clean(value, max = 240) {
  return String(value ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

const AMBIGUOUS_LANGUAGE_MARKERS = new Set([
  "a", "as", "in", "or", "die", "en", "el", "la", "los", "las", "del", "im", "am", "one",
]);

function isEnglishTitle(value) {
  const text = clean(value, 180);
  if (!text) return false;
  if (/[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{S}\s]/u.test(text)) return false;
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  if (words.some((word) => NON_ENGLISH_STRONG_MARKERS.has(word))) return false;
  const distinctiveMarkers = new Set(
    words.filter((word) => NON_ENGLISH_TITLE_MARKERS.has(word)
      && !AMBIGUOUS_LANGUAGE_MARKERS.has(word))
  );
  return distinctiveMarkers.size < 2;
}

function getTopic(originalTitle) {
  return clean(originalTitle, 180)
    .replace(/^(?:grand theft auto\s*(?:vi|6)?|gta\s*(?:vi|6)?)\s*[:|—–-]*\s*/i, "")
    .replace(/\s+(?:in|at|during)\s+(?:grand theft auto\s*)?gta?\s*(?:vi|6)\s*$/i, "")
    .replace(/^[|:—–-]+\s*/, "")
    .replace(/[👀😳🔥💀😂🤣🤯🚔⭐🦈💥🏍️🚓👊]+/gu, "")
    .replace(/\s+/g, " ")
    .replace(/[.!?…\s]+$/g, "")
    .trim();
}

function smartTitleCase(value) {
  const small = new Set(["a", "an", "the", "and", "or", "but", "to", "of", "in", "on", "at", "for", "with", "into", "from"]);
  const brands = new Map([
    ["gta", "GTA"], ["vi", "VI"], ["ufo", "UFO"], ["xqc", "xQc"],
    ["kfc", "KFC"], ["ps5", "PS5"], ["fps", "FPS"], ["npc", "NPC"],
    ["nsfw", "NSFW"], ["ai", "AI"], ["vr", "VR"],
  ]);
  return clean(value, 220).split(" ").map((word, index) => {
    if (!word) return word;
    const lower = word.toLowerCase();
    if (brands.has(lower)) return brands.get(lower);
    if (/[A-Z]/.test(word.slice(1)) && word !== word.toUpperCase()) return word;
    if (index > 0 && small.has(lower)) return lower;
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }).join(" ");
}

function fitTitle(value, maxLength = 100) {
  const text = clean(value, 300);
  if (text.length <= maxLength) return text;
  const clipped = text.slice(0, maxLength);
  const boundary = clipped.lastIndexOf(" ");
  return (boundary >= Math.floor(maxLength * 0.72) ? clipped.slice(0, boundary) : clipped).trim();
}

function appendUnique(tags, candidate) {
  const tag = clean(candidate, 90);
  if (!tag || tags.some((item) => item.toLowerCase() === tag.toLowerCase())) return;
  const used = tags.reduce((sum, item) => sum + item.length + 1, 0);
  if (tags.length < 15 && used + tag.length <= 480) tags.push(tag);
}

/**
 * Create compact, clip-specific metadata from the source title and verified creator.
 * No invented scene details, generic title templates, or keyword-stuffed descriptions.
 */
export function buildYouTubeMetadata({
  originalTitle = "",
  creatorName = "",
  sourceUrl = "",
  angle = "moment",
  hook = "",
} = {}) {
  const original = clean(originalTitle, 180);
  const creator = clean(creatorName, 80)
    .replace(/[^\p{Script=Latin}\p{M}\p{N}\s_.-]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  let topic = getTopic(original);
  // Remove a broadcaster's reaction-style preface so the title leads with the
  // actual clip subject instead of the streamer's name or repeated game name.
  if (creator) {
    const escapedCreator = creator.replaceAll(".", "\\.");
    const creatorPreface = new RegExp(
      "^" + escapedCreator + "\\s+(?:on|reacts? to|reacting to|talks? about|speaks? about|says|thinks|asks? about)\\s+",
      "i"
    );
    topic = topic.replace(creatorPreface, "").trim();
  }
  const topicWords = topic.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];
  const highRiskTopic = HIGH_RISK_TOPIC_PATTERNS.some((pattern) => pattern.test(topic));
  const nonEnglishTitle = !isEnglishTitle(topic);
  const normalizedTopic = topic.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  const genericTopic = new Set([
    "gta", "gta 6", "gta vi", "grand theft auto", "grand theft auto vi",
    "gameplay", "gta gameplay", "gta 6 gameplay", "gta vi gameplay",
    "clip", "highlight", "moment", "stream", "stream clip", "gameplay clip",
    "gaming clip", "gta 6 gameplay clip", "gta vi gameplay clip",
    "fight", "shootout", "pd shootout", "best mission", "w",
    "his reaction", "slight scratch", "dont snitch", "they did it",
    "learning things", "the internet", "xqc camera roll", "camera roll",
    "review so far", "got caught", "marlon gets cracked", "they did it",
    "matching tattoes", "matching tattoos", "mikkaa attenborough",
    "first robbery speed", "bro omega sus", "cooked them", "joe meets mandy",
    "highlight part", "automated twitch highlight",
    "you have to see this gta 6 moment", "unreal gta 6 driving moment",
  ]).has(normalizedTopic)
    || /^(?:you have to see this|you will not believe this|you won't believe this)\s+(?:gta\s*(?:vi|6)\s+)?(?:moment|clip|gameplay)$/i.test(topic)
    || /^(?:[a-z0-9_]+\s*-\s*)?highlight\s+[a-f0-9]{4,}(?:\s+part\s+\d+)?$/i.test(topic)
    || /^(?:[a-z0-9_]+\s+)?(?:highlight|stream clip)(?:\s+part\s+\d+)?$/i.test(topic)

  const usefulTopic = topic.length >= 10 && topicWords.length >= 2
    && !genericTopic && !highRiskTopic && !nonEnglishTitle;

  if (!usefulTopic) {
    return {
      title: "",
      description: "",
      tags: [],
      hashtags: [],
      topic: "",
      qualityPass: false,
      qualityReason: nonEnglishTitle
        ? "Source title is not English; untranslated source metadata is blocked."
        : highRiskTopic
          ? "Source title indicates spoiler, leak, adult/NSFW, film/TV/music-video or cutscene risk."
          : "Source title is too short or generic to support an accurate, specific title.",
    };
  }

  const containsGameName = /\bGTA\s*(?:VI|6)\b|Grand Theft Auto\s*VI/i.test(topic);
  const titleText = smartTitleCase(topic)
    .replace(/\bGta\b/gi, "GTA")
    .replace(/\bVi\b/gi, "VI")
    .replace(/\bXqc\b/gi, "xQc")
    .replace(/\bNsfw\b/gi, "NSFW");
  const title = fitTitle(
    containsGameName ? titleText : titleText + " | GTA 6",
    100,
  );

  const descriptionTopic = containsGameName ? topic : topic + " in GTA 6";
  const descriptionParts = [
    descriptionTopic.replace(/[.!?…\s]+$/g, "") + ".",
    creator ? "Clip creator: " + creator + "." : "",
    sourceUrl ? "Original Twitch clip: " + clean(sourceUrl, 500) : "",
    "Follow VI RUSH for more GTA 6 clips and gameplay moments.",
  ].filter(Boolean);

  const relevantRules = TOPIC_RULES.filter((rule) => rule.test.test(topic));
  const hashtags = ["#GTA6", "#GTAVI"];
  if (relevantRules.length) hashtags.push(relevantRules[0].hashtag);
  hashtags.push("#Shorts");
  descriptionParts.push(hashtags.join(" "));
  const description = descriptionParts.join("\n\n").slice(0, 5000);

  const tags = [];
  for (const tag of BASE_TAGS) appendUnique(tags, tag);

  const topicTagText = clean(topic.replace(/\bGTA\s*VI\b/gi, "GTA 6"), 60);
  if (topicTagText && topicTagText.length <= 58) {
    appendUnique(tags, /\bGTA\s*6\b/i.test(topicTagText) ? topicTagText : "GTA 6 " + topicTagText);
  }
  for (const rule of relevantRules.slice(0, 3)) appendUnique(tags, rule.tag);
  if (creator && creator.length <= 40 && !/^(unknown|twitch creator)$/i.test(creator)) {
    appendUnique(tags, creator);
  }

  return {
    title,
    description,
    tags,
    hashtags,
    topic,
    qualityPass: true,
    qualityReason: "",
  };
}
