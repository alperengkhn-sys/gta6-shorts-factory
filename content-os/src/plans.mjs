export const PRODUCT = Object.freeze({
  code: "VI-RUSH-FACTORY",
  name: "VI RUSH Content OS",
  version: "1.0.0"
});

export const PLANS = Object.freeze({
  standard: Object.freeze({
    label: "Professional",
    oneTimePriceUsd: 799,
    limits: Object.freeze({ connectors: 5, brands: 1, pipelines: 5, destinations: 3, monthlyJobs: 1500, members: 1 }),
    features: Object.freeze(["source_connectors", "custom_api", "rss", "twitch", "youtube_source", "video_render", "youtube_publish", "instagram_publish", "tiktok_publish", "basic_analytics", "rights_audit", "brand_watermark"])
  }),
  studio: Object.freeze({
    label: "Studio",
    oneTimePriceUsd: 1299,
    limits: Object.freeze({ connectors: 20, brands: 5, pipelines: 25, destinations: 10, monthlyJobs: 10000, members: 5 }),
    features: Object.freeze(["source_connectors", "custom_api", "rss", "twitch", "youtube_source", "kick", "drive", "dropbox", "video_render", "youtube_publish", "instagram_publish", "tiktok_publish", "facebook_publish", "advanced_analytics", "learning_feedback", "ab_variants", "rights_audit", "brand_watermark", "multi_brand"])
  }),
  agency: Object.freeze({
    label: "Agency",
    oneTimePriceUsd: 2499,
    limits: Object.freeze({ connectors: 999999, brands: 999999, pipelines: 999999, destinations: 999999, monthlyJobs: 999999, members: 999999 }),
    features: Object.freeze(["source_connectors", "custom_api", "rss", "twitch", "youtube_source", "kick", "drive", "dropbox", "video_render", "youtube_publish", "instagram_publish", "tiktok_publish", "facebook_publish", "linkedin_publish", "advanced_analytics", "learning_feedback", "ab_variants", "rights_audit", "brand_watermark", "multi_brand", "workspaces", "team_roles", "white_label", "client_portals", "priority_queue"])
  })
});

export function normalizePlan(value) {
  const key = String(value || "").trim().toLowerCase();
  const normalized = key === "professional" ? "standard" : key;
  return Object.hasOwn(PLANS, normalized) ? normalized : null;
}

export function hasFeature(plan, feature) {
  const normalized = normalizePlan(plan);
  return !!normalized && PLANS[normalized].features.includes(feature);
}

export function assertLimit(plan, resource, currentCount, requestedCount = 1) {
  const normalized = normalizePlan(plan);
  if (!normalized) return { ok: false, reason: "unknown_plan" };
  const limit = PLANS[normalized].limits[resource];
  if (typeof limit !== "number") return { ok: false, reason: "unknown_limit" };
  const current = Math.max(0, Number(currentCount) || 0);
  const requested = Math.max(1, Number(requestedCount) || 1);
  return current + requested <= limit
    ? { ok: true, limit, remaining: limit - current - requested }
    : { ok: false, reason: "plan_limit_reached", limit, current, requested };
}

export function publicPlanCatalog() {
  return Object.entries(PLANS).map(([id, plan]) => ({
    id, label: plan.label, oneTimePriceUsd: plan.oneTimePriceUsd,
    limits: plan.limits, features: plan.features
  }));
}
