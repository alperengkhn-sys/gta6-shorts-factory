import { assertPublicHttpsUrl } from "../security.mjs";

function readPath(object, path) {
  return String(path || "").split(".").filter(Boolean).reduce((value, key) => {
    if (value == null) return undefined;
    return /^\d+$/.test(key) ? value[Number(key)] : value[key];
  }, object);
}

export async function fetchHttpJson(config, secret, fetchImpl = fetch) {
  const url = await assertPublicHttpsUrl(config.url);
  const headers = { Accept: "application/json", "User-Agent": "VI-RUSH-Content-OS/1.0" };
  if (config.auth_type === "bearer") headers.Authorization = "Bearer " + String(secret || "");
  if (config.auth_type === "api_key") headers[String(config.api_key_header || "X-API-Key")] = String(secret || "");
  const response = await fetchImpl(url, { method: "GET", headers, redirect: "manual", signal: AbortSignal.timeout(20000) });
  if (response.status >= 300 && response.status < 400) throw new Error("Redirects are blocked for custom API sources; use the final HTTPS endpoint.");
  if (!response.ok) throw new Error("Custom API returned HTTP " + response.status + ".");
  const body = await response.text();
  if (body.length > 5_000_000) throw new Error("Custom API response exceeded 5 MB.");
  let json;
  try { json = JSON.parse(body); } catch { throw new Error("Custom API response is not valid JSON."); }
  const collection = readPath(json, config.items_path || "items");
  if (!Array.isArray(collection)) throw new Error("Custom API items_path must resolve to a JSON array.");
  return collection.slice(0, Math.min(500, Math.max(1, Number(config.max_items) || 100))).map((item, index) => ({
    externalId: String(readPath(item, config.id_path || "id") ?? index),
    title: String(readPath(item, config.title_path || "title") || "Untitled source").slice(0, 300),
    description: String(readPath(item, config.description_path || "description") || "").slice(0, 4000),
    sourceUrl: String(readPath(item, config.url_path || "url") || ""),
    mediaUrl: String(readPath(item, config.media_url_path || "media_url") || ""),
    creatorName: String(readPath(item, config.creator_path || "creator") || ""),
    publishedAt: readPath(item, config.published_at_path || "published_at") || null,
    provider: "http_json"
  }));
}
