const BASE_TAGS = [
  "GTA 6", "GTA VI", "Grand Theft Auto VI", "GTA 6 gameplay",
  "GTA 6 clips", "GTA VI gameplay", "GTA 6 Shorts", "gaming shorts", "VI RUSH",
];

const ANGLE_TAGS = {
  police: ["GTA 6 police chase", "GTA 6 police shootout", "GTA 6 cops", "GTA 6 law enforcement"],
  vehicle: ["GTA 6 cars", "GTA 6 driving"],
  comedy: ["GTA 6 funny moments", "GTA 6 fails"],
  discovery: ["GTA 6 secrets", "GTA 6 hidden details"],
  explosion: ["GTA 6 action", "GTA 6 explosions"],
  combat: ["GTA 6 combat", "GTA 6 fights"],
  detail: ["GTA 6 gameplay details", "GTA 6 graphics"],
  mission: ["GTA 6 missions", "GTA 6 heists"],
  character: ["GTA 6 characters"],
  mature: ["GTA 6 nightlife"],
  relationship: ["GTA 6 relationships"],
};

const ANGLE_TITLE_PREFIX = {
  police: "GTA 6 Police Action: ",
  vehicle: "GTA 6 Driving: ",
  comedy: "GTA 6 Funny Moment: ",
  discovery: "GTA 6 Hidden Detail: ",
  explosion: "GTA 6 Explosive Action: ",
  combat: "GTA 6 Combat: ",
  detail: "GTA 6 Gameplay Detail: ",
  mission: "GTA 6 Mission: ",
  character: "GTA 6 Character Moment: ",
  mature: "GTA 6 Nightlife: ",
  relationship: "GTA 6 Story Moment: ",
};

const ANGLE_HASHTAGS = {
  police: "#GTA6Police",
  vehicle: "#GTA6Cars",
  comedy: "#GTA6Funny",
  discovery: "#GTA6Secrets",
  explosion: "#GTA6Action",
  combat: "#GTA6Combat",
  detail: "#GTA6Details",
  mission: "#GTA6Missions",
  character: "#GTA6Characters",
  mature: "#GTA6Nightlife",
  relationship: "#GTA6Story",
};

const GENERIC_TOPICS = new Set([
  "gta", "gta 6", "gta vi", "grand theft auto", "grand theft auto vi",
  "gameplay", "gta gameplay", "gta 6 gameplay", "gta vi gameplay",
  "clip", "highlight", "moment", "stream", "stream clip",
  "w", "fight", "shootout", "pd shootout", "best mission", "gameplay",
]);

const NON_ENGLISH_TITLE_MARKERS = new Set([
  // Spanish
  "el", "la", "los", "las", "del", "que", "una", "uno", "por", "para", "con", "pero", "como", "en", "jugador", "jugadores", "persecucion", "persecución", "policia", "policía", "policial", "coches", "coche", "increible", "increíble", "gracioso", "graciosa", "mira",
  // Portuguese
  "os", "as", "dos", "das", "uma", "uns", "umas", "nao", "não", "voce", "você", "jogador", "jogadores", "perseguicao", "perseguição", "carro", "carros", "incrivel", "incrível", "engracado", "engraçado",
  // German
  "der", "die", "das", "den", "dem", "des", "ein", "eine", "einer", "und", "oder", "mit", "auf", "zu", "ist", "im", "am", "von", "fur", "für", "beim", "rein", "leute", "fallen", "polizei", "verfolgungsjagd", "unfall", "unglaublich",
  // French
  "le", "les", "des", "du", "et", "dans", "avec", "pour", "une", "sur", "pas", "qui", "voiture", "voitures", "poursuite", "incroyable", "joueur",
  // Italian
  "il", "lo", "gli", "di", "del", "della", "che", "per", "nel", "nella", "con", "inseguimento", "macchina", "macchine", "giocatore", "incredibile",
  // Turkish
  "ve", "bir", "bu", "şu", "için", "cok", "çok", "gibi", "oyuncu", "araba", "polis", "kaza", "inanilmaz", "inanılmaz", "komik", "kovalamaca",
]);
const NON_ENGLISH_STRONG_MARKERS = new Set([
  "persecucion", "persecución", "policia", "policía", "policial", "increible", "increíble", "gracioso", "perseguicao", "perseguição", "carro", "incrivel", "incrível",
  "verfolgungsjagd", "polizei", "unglaublich", "poursuite", "voiture", "incrediblement",
  "inseguimento", "giocatore", "kovalamaca", "inanilmaz", "inanılmaz",
]);

function isEnglishTitle(value) {
  const text = clean(value, 180);
  if (!text) return false;
  // Non-Latin source titles are not uploaded with untranslated metadata.
  if (/[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{S}\s]/u.test(text)) return false;
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const markers = new Set(words.filter((word) => NON_ENGLISH_TITLE_MARKERS.has(word)));
  return markers.size < 2 && !words.some((word) => NON_ENGLISH_STRONG_MARKERS.has(word));
}

const HIGH_RISK_TOPIC_PATTERNS = [
  /ending|final ending|story ending|plot twist|story spoiler|spoiler/i,
  /leak(?:ed)?|pre[- ]release|early access footage/i,
  /full movie|movie scene|tv show|television show|silent movie|music video/i,
  /cutscene compilation|isolated cutscene|cinematic compilation|game trailer/i,
];

function clean(value, max = 240) {
  return String(value ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function getTopic(originalTitle) {
  return clean(originalTitle)
    .replace(/^(?:grand theft auto\s*(?:vi|6)?|gta\s*(?:vi|6)?)\s*[:|—–-]*\s*/i, "")
    .replace(/\s+(?:in|at|during)\s+gta\s*(?:vi|6)\s*$/i, "")
    .replace(/^[|:—–-]+\s*/, "")
    .trim();
}

function fitTitle(value, maxLength) {
  const text = clean(value, 500);
  if (text.length <= maxLength) return text;
  const clipped = text.slice(0, maxLength);
  const boundary = clipped.lastIndexOf(" ");
  return (boundary >= Math.floor(maxLength * 0.65) ? clipped.slice(0, boundary) : clipped).trim();
}

function appendUnique(tags, candidate) {
  const tag = clean(candidate, 100);
  if (!tag || tags.some((item) => item.toLowerCase() === tag.toLowerCase())) return;
  const used = tags.reduce((sum, item) => sum + item.length + 1, 0);
  if (tags.length < 20 && used + tag.length <= 480) tags.push(tag);
}

/**
 * Build English-only YouTube metadata from known Twitch source fields.
 * Non-English source titles are rejected rather than copied into English-channel metadata.
 */
export function buildYouTubeMetadata({
  originalTitle = "",
  creatorName = "",
  sourceUrl = "",
  angle = "moment",
  hook = "",
} = {}) {
  const original = clean(originalTitle, 180) || "GTA 6 clip";
  const creator = clean(creatorName, 80).replace(/[^\p{Script=Latin}\p{M}\p{N}\s_.-]/gu, "").trim();
  const topic = getTopic(original);
  const topicWords = topic.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];
  const highRiskTopic = HIGH_RISK_TOPIC_PATTERNS.some((pattern) => pattern.test(topic));
  const nonEnglishTitle = !isEnglishTitle(topic);
  const usefulTopic = topic.length >= 8
    && topicWords.length >= 2
    && !GENERIC_TOPICS.has(topic.toLowerCase())
    && !highRiskTopic
    && !nonEnglishTitle;
  const titleSuffix = " | VI RUSH #Shorts";
  const hookText = clean(hook, 40);
  const creatorSuffix = creator ? " — " + creator : "";
  const titlePrefix = ANGLE_TITLE_PREFIX[angle] || "GTA 6: ";
  const titleTopic = fitTitle(
    topic,
    Math.max(8, 100 - titleSuffix.length - titlePrefix.length - creatorSuffix.length),
  );
  const titleBase = usefulTopic
    ? titlePrefix + titleTopic + creatorSuffix
    : creator ? "GTA 6 Stream Clip: " + creator : "GTA 6 Gameplay Clip";
  const title = fitTitle(titleBase, 100 - titleSuffix.length) + titleSuffix;

  const descriptionParts = [
    "Grand Theft Auto VI (GTA 6) clip from " + (creator || "a Twitch creator") + (usefulTopic ? " — " + topic : "") + ".",
    hookText ? hookText + "." : "",
    'Original clip title: "' + original + '".',
    "Follow VI RUSH for more GTA VI gameplay clips and creator highlights.",
  ].filter(Boolean);
  if (sourceUrl) descriptionParts.push("Original source: " + clean(sourceUrl, 500));
  const hashtags = ["#GTA6", "#GTAVI"];
  if (ANGLE_HASHTAGS[angle]) hashtags.push(ANGLE_HASHTAGS[angle]);
  hashtags.push("#GamingShorts", "#Shorts");
  descriptionParts.push(hashtags.join(" "));
  const description = descriptionParts.join("\n\n").slice(0, 5000);

  const tags = [];
  for (const tag of BASE_TAGS) appendUnique(tags, tag);
  for (const tag of ANGLE_TAGS[angle] || []) appendUnique(tags, tag);
  if (usefulTopic) {
    appendUnique(tags, original);
    // Only prefix a translated-language keyword phrase when it is Latin-script;
    // never fabricate broken combinations such as "GTA 6 радует".
    if (topic.length <= 65 && /^[\p{Script=Latin}\p{M}\p{N}\s'’\-]+$/u.test(topic)) {
      appendUnique(tags, "GTA 6 " + topic);
    }
  }
  if (creator) {
    appendUnique(tags, creator);
    appendUnique(tags, creator + " Twitch");
  }

  return {
    title,
    description,
    tags,
    hashtags,
    topic: usefulTopic ? topic : "",
    qualityPass: usefulTopic,
    qualityReason: usefulTopic ? "" : nonEnglishTitle
      ? "Source title is not English; non-English source metadata is excluded from this English-language channel."
      : highRiskTopic
        ? "Source title indicates a spoiler, leak, film/TV/music-video or cutscene compilation risk."
        : "Source title is too short, generic or not descriptive enough for a truthful unique title.",
  };
}
