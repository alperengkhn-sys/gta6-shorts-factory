export const JOB_STATES = Object.freeze([
  "discovered", "rights_review", "analyzing", "selected", "rendering",
  "quality_check", "ready", "publishing", "published", "rejected", "failed"
]);

const TRANSITIONS = Object.freeze({
  discovered: ["rights_review", "rejected"],
  rights_review: ["analyzing", "rejected"],
  analyzing: ["selected", "rejected", "failed"],
  selected: ["rendering", "rejected"],
  rendering: ["quality_check", "failed"],
  quality_check: ["ready", "rejected", "failed"],
  ready: ["publishing"],
  publishing: ["published", "failed", "ready"],
  published: [],
  rejected: [],
  failed: ["rights_review", "analyzing", "rendering"]
});

export function transitionJob(job, nextState, detail = {}) {
  const current = String(job.status || "");
  if (!JOB_STATES.includes(current) || !JOB_STATES.includes(nextState)) throw new Error("Unknown workflow state.");
  if (!TRANSITIONS[current].includes(nextState)) throw new Error("Invalid workflow transition: " + current + " -> " + nextState + ".");
  if (["analyzing", "selected", "rendering", "quality_check", "ready", "publishing", "published"].includes(nextState) && job.rightsStatus !== "cleared") {
    throw new Error("Rights must be cleared with evidence before analysis, rendering or publication.");
  }
  return { ...job, ...detail, status: nextState, updatedAt: new Date().toISOString() };
}

export function validateRightsEvidence(input) {
  const status = String(input.rightsStatus || "").toLowerCase();
  const evidence = String(input.rightsEvidence || "").trim();
  if (status !== "cleared") return { ok: false, reason: "rights_not_cleared" };
  if (!evidence || evidence.length < 4) return { ok: false, reason: "rights_evidence_required" };
  return { ok: true };
}

export function stableContentKey(item) {
  const provider = String(item.provider || "manual").toLowerCase();
  const id = String(item.externalId || "").trim();
  const url = String(item.sourceUrl || "").trim();
  if (!id && !url) throw new Error("A source must have a stable external ID or source URL.");
  return provider + ":" + (id || url);
}

export function scoreContent(item) {
  const title = String(item.title || "").trim();
  const description = String(item.description || "").trim();
  const duration = Number(item.durationSeconds || 0);
  let score = 25;
  if (title.length >= 12 && title.length <= 120) score += 15;
  if (description.length >= 20) score += 5;
  if (duration >= 15 && duration <= 180) score += 15;
  if (item.hasSpeech) score += 10;
  if (item.hasClearEvent) score += 15;
  if (item.isDuplicate) score -= 100;
  if (item.lowQuality) score -= 40;
  return Math.max(0, Math.min(100, score));
}

export function buildPlatformVariant(base, platform) {
  const copy = { ...base };
  const key = String(platform || "").toLowerCase();
  const limits = { youtube: 100, instagram: 2200, tiktok: 2200, facebook: 2200, linkedin: 3000 };
  copy.platform = key;
  copy.title = String(base.title || "").slice(0, limits[key] || 100);
  copy.description = String(base.description || "").slice(0, limits[key] || 1000);
  copy.aspectRatio = "9:16";
  copy.exportPreset = key === "youtube" ? "shorts" : key === "instagram" ? "reels" : key === "tiktok" ? "tiktok" : "vertical";
  return copy;
}

export const SCHEDULE_INTERVALS = Object.freeze([0,15,30,60,360,1440]);
export function validateScheduleInterval(value) {
  const interval=Number(value ?? 0);
  return Number.isInteger(interval) && SCHEDULE_INTERVALS.includes(interval)
    ? { ok:true, intervalMinutes:interval }
    : { ok:false, reason:"invalid_schedule_interval", allowed:SCHEDULE_INTERVALS };
}
