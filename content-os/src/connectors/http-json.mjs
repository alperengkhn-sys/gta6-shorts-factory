import { assertPublicHttpsUrl } from "../security.mjs";

function readPath(object, path) {
  return String(path || "").split(".").filter(Boolean).reduce((value, key) => {
    if (value == null) return undefined;
    return /^\d+$/.test(key) ? value[Number(key)] : value[key];
  }, object);
}

async function oauth2Token(config, secret, fetchImpl) {
  const tokenUrl = await assertPublicHttpsUrl(config.token_url);
  const form = new URLSearchParams({ grant_type:"client_credentials", client_id:String(secret.client_id||""), client_secret:String(secret.client_secret||"") });
  if (config.scope) form.set("scope",String(config.scope));
  if (config.audience) form.set("audience",String(config.audience));
  const response = await fetchImpl(tokenUrl,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","Accept":"application/json"},body:form,redirect:"manual",signal:AbortSignal.timeout(20000)});
  if (response.status>=300&&response.status<400) throw new Error("OAuth token redirects are blocked; use the final HTTPS token endpoint.");
  const data=await response.json().catch(()=>({}));
  if (!response.ok||!data.access_token) throw new Error("OAuth2 client-credentials token request failed.");
  return String(data.access_token);
}

export async function buildCustomApiHeaders(config, credentials, fetchImpl = fetch) {
  const secret = typeof credentials === "string" ? credentials : String(credentials?.api_secret || credentials?.access_token || credentials?.token || "");
  const headers = { Accept:"application/json", "User-Agent":"VI-RUSH-Content-OS/1.0" };
  if (config.auth_type === "bearer") headers.Authorization = "Bearer " + secret;
  if (config.auth_type === "api_key") headers[String(config.api_key_header || "X-API-Key")] = secret;
  if (config.auth_type === "oauth2_client_credentials") {
    const token = await oauth2Token(config, credentials || {}, fetchImpl);
    headers.Authorization = "Bearer " + token;
  }
  return headers;
}

export async function fetchHttpJson(config, credentials, fetchImpl = fetch) {
  const secret = typeof credentials === "string" ? credentials : String(credentials?.api_secret || credentials?.access_token || credentials?.token || "");
  const url = await assertPublicHttpsUrl(config.url);
  const headers = await buildCustomApiHeaders(config, credentials, fetchImpl);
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
    mediaUrl: String(readPath(item, config.media_url_path || "media_url") || ""),\n    durationSeconds: Number(readPath(item, config.duration_path || "duration_seconds") || 0) || null,
    creatorName: String(readPath(item, config.creator_path || "creator") || ""),
    publishedAt: readPath(item, config.published_at_path || "published_at") || null,
    provider: "http_json"
  }));
}
