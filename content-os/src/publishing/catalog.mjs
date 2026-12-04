export const DESTINATIONS = Object.freeze([
  { id: "youtube", label: "YouTube Shorts", feature: "youtube_publish", adapter: "youtube", mode: "direct_post", status: "adapter" },
  { id: "instagram", label: "Instagram Reels", feature: "instagram_publish", adapter: "instagram", mode: "direct_post", status: "adapter" },
  { id: "tiktok", label: "TikTok", feature: "tiktok_publish", adapter: "tiktok", mode: "direct_post", status: "adapter" },
  { id: "facebook", label: "Facebook Reels", feature: "facebook_publish", adapter: "meta", mode: "direct_post", status: "catalog" },
  { id: "linkedin", label: "LinkedIn Video", feature: "linkedin_publish", adapter: "linkedin", mode: "direct_post", status: "catalog" }
]);

export function destinationById(id) {
  return DESTINATIONS.find(item => item.id === id) || null;
}

export function validateDestinationSelection(ids, planFeatures) {
  const unique = [...new Set((ids || []).map(x => String(x).toLowerCase()))];
  if (!unique.length) return { ok: false, reason: "destination_required" };
  const unknown = unique.filter(id => !destinationById(id));
  if (unknown.length) return { ok: false, reason: "unknown_destination", unknown };
  const blocked = unique.filter(id => !planFeatures.includes(destinationById(id).feature));
  if (blocked.length) return { ok: false, reason: "plan_feature_required", blocked };
  return { ok: true, destinations: unique };
}
