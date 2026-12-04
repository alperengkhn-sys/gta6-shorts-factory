import { createServer } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { Transform } from "node:stream";
import { pipeline as streamPipeline } from "node:stream/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { Queue } from "bullmq";
import Redis from "ioredis";
import { pool, initDb, getDefaultWorkspaceId, getSetting, setSetting } from "./db.mjs";
import { encryptSecret, decryptSecret, safeEqual } from "./security.mjs";
import { LicenseClient } from "./licensing/client.mjs";
import { buildInstallationFingerprint } from "./licensing/identity.mjs";
import { PRODUCT, PLANS, normalizePlan, hasFeature, assertLimit, publicPlanCatalog } from "./plans.mjs";
import { SOURCE_CONNECTORS, getSourceConnector } from "./connectors/catalog.mjs";
import { DESTINATIONS, destinationById } from "./publishing/catalog.mjs";
import { validateDestinationSelection } from "./publishing/catalog.mjs";
import { fetchRssItems } from "./connectors/rss.mjs";
import { fetchHttpJson } from "./connectors/http-json.mjs";
import { fetchTwitchClips } from "./connectors/twitch.mjs";
import { fetchYouTubePlaylist } from "./connectors/youtube.mjs";
import { queryTikTokCreator } from "./publishing/tiktok.mjs";
import { validateRightsEvidence, validateScheduleInterval } from "./pipeline/engine.mjs";
import { validateAutomationSettings } from "./pipeline/automation-policy.mjs";

const PORT = Number(process.env.PORT || 8787);
const DATA_DIR = process.env.DATA_DIR || "/app/data";
const QUEUE_NAME = "vi-rush-content-os";
const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: null });
const queue = new Queue(QUEUE_NAME, { connection: redis });
const licenseClient = new LicenseClient({ baseUrl: process.env.LICENSE_SERVER_URL });
const sessions = new Map();
const loginAttempts = new Map();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;
let installIdCache = null;

function clientAddress(req) {
  const cloudflareIp = String(req.headers["cf-connecting-ip"] || "").trim();
  return cloudflareIp || String(req.socket.remoteAddress || "unknown").slice(0,120);
}

function loginRateLimit(ip, success = false) {
  const now = Date.now();
  if (success) {
    loginAttempts.delete(ip);
    return { allowed:true };
  }
  let record = loginAttempts.get(ip);
  if (!record || record.resetAt <= now) {
    record = { count:0, resetAt:now+LOGIN_WINDOW_MS, blockedUntil:0 };
  }
  if (record.blockedUntil > now) {
    return { allowed:false, retryAfterSeconds:Math.ceil((record.blockedUntil-now)/1000) };
  }
  record.count += 1;
  if (record.count >= LOGIN_MAX_ATTEMPTS) {
    record.blockedUntil = now + LOGIN_WINDOW_MS;
    loginAttempts.set(ip,record);
    return { allowed:false, retryAfterSeconds:Math.ceil(LOGIN_WINDOW_MS/1000) };
  }
  loginAttempts.set(ip,record);
  if (loginAttempts.size > 5000) {
    for (const [key,value] of loginAttempts) {
      if (value.resetAt <= now || value.blockedUntil <= now && value.count < LOGIN_MAX_ATTEMPTS) loginAttempts.delete(key);
      if (loginAttempts.size <= 4000) break;
    }
  }
  return { allowed:true, remaining:LOGIN_MAX_ATTEMPTS-record.count };
}

function sendJson(res, status, payload, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(payload));
}

function setCookie(res, value, request) {
  const secure = request.headers["x-forwarded-proto"] === "https" || request.socket.encrypted;
  res.setHeader("Set-Cookie", "vrcos_session=" + value + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" + Math.floor(SESSION_TTL_MS / 1000) + (secure ? "; Secure" : ""));
}

function cookieValue(header, name) {
  const parts = String(header || "").split(";");
  for (const part of parts) {
    const pos = part.indexOf("=");
    if (pos > 0 && part.slice(0, pos).trim() === name) return decodeURIComponent(part.slice(pos + 1).trim());
  }
  return "";
}

function hasSession(req) {
  const token = cookieValue(req.headers.cookie, "vrcos_session");
  const expiry = sessions.get(token);
  if (!token || !expiry || expiry < Date.now()) {
    sessions.delete(token);
    return false;
  }
  sessions.set(token, Date.now() + SESSION_TTL_MS);
  return true;
}

async function readBody(req, maxBytes = 2_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(new Error("Request body is too large."), { statusCode: 413 });
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("Request body must be valid JSON."), { statusCode: 400 }); }
}

function safeName(value, fallback) {
  const result = String(value || "").trim().replace(/[\\u0000-\\u001f]/g, "").slice(0, 120);
  return result || fallback;
}

async function installationId() {
  if (installIdCache) return installIdCache;
  await mkdir(DATA_DIR, { recursive: true });
  const file = join(DATA_DIR, "installation-id");
  let persistentId = "";
  try { persistentId = (await readFile(file, "utf8")).trim(); }
  catch {
    persistentId = randomUUID();
    await writeFile(file, persistentId + "\n", { mode: 0o600 });
  }
  if (!/^[0-9a-f-]{36}$/i.test(persistentId)) {
    throw new Error("Persistent installation ID is invalid; preserve the /app/data volume.");
  }
  let hostMachineId = "";
  try { hostMachineId = (await readFile("/host-machine-id", "utf8")).trim(); }
  catch {
    try { hostMachineId = (await readFile("/etc/machine-id", "utf8")).trim(); }
    catch { throw new Error("Host machine ID is unavailable. Mount /etc/machine-id into /host-machine-id for one-device license binding."); }
  }
  if (!/^[0-9a-f-]{16,128}$/i.test(hostMachineId)) throw new Error("Host machine ID is invalid.");
  installIdCache = buildInstallationFingerprint(persistentId,hostMachineId);
  return installIdCache;
}

async function storedLicenseKey() {
  const cipher = await getSetting("license_key_cipher");
  if (cipher) return decryptSecret(cipher);
  return String(process.env.LICENSE_KEY || "").trim();
}

async function currentLicense(force = false) {
  const key = await storedLicenseKey();
  if (!key) return { ok: false, reason: "not_activated" };
  try {
    const result = await licenseClient.verify(key, await installationId(), force);
    if (result.ok && !normalizePlan(result.plan)) return { ok: false, reason: "unknown_plan" };
    return result;
  } catch (error) {
    return { ok: false, reason: "license_service_unavailable", detail: String(error.message || error) };
  }
}

function featureSet(plan) {
  const normalized = normalizePlan(plan);
  return normalized ? PLANS[normalized].features : [];
}

function requireFeature(license, feature) {
  if (!hasFeature(license.plan, feature)) {
    throw Object.assign(new Error("Your license plan does not include: " + feature + "."), { statusCode: 403, code: "plan_feature_required" });
  }
}

async function countRows(table, workspaceId) {
  const allowed = new Set(["workspaces", "connectors", "brands", "pipelines", "destinations"]);
  if (!allowed.has(table)) throw new Error("Invalid limit resource.");
  const result = table === "workspaces"
    ? await pool.query("SELECT COUNT(*)::int AS n FROM workspaces WHERE status=$1 AND slug<>$2", ["active","default"])
    : await pool.query("SELECT COUNT(*)::int AS n FROM " + table + " WHERE workspace_id=$1", [workspaceId]);
  return Number(result.rows[0]?.n || 0);
}

async function checkLimit(license, table, workspaceId, requested = 1) {
  const count = await countRows(table, workspaceId);
  const resource = table === "destinations" ? "destinations" : table;
  const result = assertLimit(license.plan, resource, count, requested);
  if (!result.ok) throw Object.assign(new Error("The " + table + " limit for your plan has been reached."), { statusCode: 403, code: result.reason, limit: result.limit });
}

async function testConnector(type, config, credentials) {
  if (type === "rss") return fetchRssItems(config.feed_url);
  if (type === "http_json") return fetchHttpJson(config, credentials);
  if (type === "twitch") return fetchTwitchClips(config, credentials);
  if (type === "youtube") return fetchYouTubePlaylist(config, credentials);
  if (type === "local_upload") return [];
  throw Object.assign(new Error("This provider adapter is not implemented in this build."), { statusCode: 501 });
}

async function createJob({ workspaceId, pipelineId = null, itemId = null, type, stage, output = {}, license }) {
  if (!license?.plan) throw Object.assign(new Error("A valid license is required to queue jobs."), { statusCode: 402 });
  const planKey = normalizePlan(license.plan);
  const quota = PLANS[planKey].limits.monthlyJobs;
  const usage = await pool.query("SELECT COUNT(*)::int AS n FROM jobs WHERE workspace_id=$1 AND created_at >= date_trunc($2, NOW()) AND type <> $3", [workspaceId, "month", "poll_tiktok_status"]);
  if (Number(usage.rows[0]?.n || 0) >= quota) throw Object.assign(new Error("The monthly job allowance for your license has been reached."), { statusCode: 403, code:"monthly_job_limit_reached", limit:quota });
  const id = randomUUID();
  await pool.query(
    "INSERT INTO jobs(id,workspace_id,pipeline_id,content_item_id,type,status,stage,output) VALUES($1,$2,$3,$4,$5,'queued',$6,$7::jsonb)",
    [id, workspaceId, pipelineId, itemId, type, stage, JSON.stringify(output)]
  );
  await queue.add(type, { jobId: id, workspaceId, pipelineId, itemId, output, ...output }, {
    jobId: id, attempts: type === "publish_item" ? 1 : 3,
    backoff: { type: "exponential", delay: 5000 }, removeOnComplete: 500, removeOnFail: 1000
  });
  return id;
}

function connectorDto(row) {
  return { id: row.id, name: row.name, type: row.type, config: row.config, status: row.status, lastSyncAt: row.last_sync_at, lastError: row.last_error, createdAt: row.created_at, credentialsConfigured: Boolean(row.credentials_cipher) };
}
function destinationDto(row) {
  return { id: row.id, name: row.name, platform: row.platform, config: row.config, status: row.status, createdAt: row.created_at, credentialsConfigured: Boolean(row.credentials_cipher) };
}
function publicItem(row) {
  return { id:row.id, provider:row.provider, title:row.title, description:row.description, sourceUrl:row.source_url, creatorName:row.creator_name, publishedAt:row.published_at, durationSeconds:row.duration_seconds, rightsStatus:row.rights_status, rightsEvidence:row.rights_evidence, status:row.status, score:row.score, createdAt:row.created_at };
}

async function route(req, res) {
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname;
  const method = req.method || "GET";
  if (method === "GET" && path === "/api/v1/health") return sendJson(res, 200, { ok:true, product:PRODUCT.name, version:PRODUCT.version });
  if (method === "GET" && path === "/") {
    const html = await readFile(resolve("public/index.html"));
    res.writeHead(200, { "Content-Type":"text/html; charset=utf-8", "Cache-Control":"no-store" });
    return res.end(html);
  }
  if (method === "POST" && path === "/api/v1/auth/login") {
    const ip = clientAddress(req);
    const now = Date.now();
    const existingAttempt = loginAttempts.get(ip);
    if (existingAttempt?.blockedUntil > now) {
      const retryAfterSeconds = Math.ceil((existingAttempt.blockedUntil-now)/1000);
      return sendJson(res,429,{error:"Too many login attempts. Try again later.",retryAfterSeconds},{"Retry-After":String(retryAfterSeconds)});
    }
    const body = await readBody(req,16_384);
    if (!process.env.ADMIN_PASSWORD || !safeEqual(body.password, process.env.ADMIN_PASSWORD)) {
      const rate = loginRateLimit(ip);
      return sendJson(res,rate.allowed?401:429,{error:rate.allowed?"Invalid login.":"Too many login attempts. Try again later.",retryAfterSeconds:rate.retryAfterSeconds||0},rate.retryAfterSeconds?{"Retry-After":String(rate.retryAfterSeconds)}:{});
    }
    loginRateLimit(ip,true);
    if (sessions.size >= 10000) {
      for (const [key,expiry] of sessions) {
        if (expiry < now) sessions.delete(key);
        if (sessions.size < 9000) break;
      }
    }
    const token = randomBytes(32).toString("base64url");
    sessions.set(token, now + SESSION_TTL_MS);
    setCookie(res, token, req);
    return sendJson(res, 200, { ok:true, expiresInSeconds:SESSION_TTL_MS / 1000 });
  }
  if (method === "GET" && path === "/api/v1/auth/me") return hasSession(req) ? sendJson(res, 200, { ok:true, product:PRODUCT }) : sendJson(res, 401, { error:"Login required." });
  if (method === "POST" && path === "/api/v1/auth/logout") {
    const token = cookieValue(req.headers.cookie, "vrcos_session");
    sessions.delete(token);
    res.setHeader("Set-Cookie", "vrcos_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
    return sendJson(res, 200, { ok:true });
  }

  if (!hasSession(req)) return sendJson(res, 401, { error:"Login required." });
  const defaultWorkspaceId = await getDefaultWorkspaceId();
  let workspaceId = defaultWorkspaceId;
  const requestedWorkspaceId = String(req.headers["x-workspace-id"] || "").trim();
  if (requestedWorkspaceId) {
    const selectedWorkspace = await pool.query("SELECT id FROM workspaces WHERE id=$1 AND status=$2", [requestedWorkspaceId,"active"]);
    if (!selectedWorkspace.rowCount) return sendJson(res,404,{error:"Workspace not found or inactive."});
    workspaceId = selectedWorkspace.rows[0].id;
  }

  if (method === "GET" && path === "/api/v1/license") {
    const license = await currentLicense();
    return sendJson(res, 200, { ...license, product:PRODUCT, installationId:await installationId(), plans:publicPlanCatalog() });
  }
  if (method === "POST" && path === "/api/v1/license/activate") {
    const body = await readBody(req);
    const key = String(body.licenseKey || "").trim().toUpperCase();
    if (!/^VI-RUSH-[A-F0-9]{48}$/.test(key)) return sendJson(res, 400, { error:"License key format is invalid." });
    const checked = await licenseClient.verify(key, await installationId(), true);
    if (!checked.ok) return sendJson(res, 403, { error:"License activation was rejected.", reason:checked.reason });
    await setSetting("license_key_cipher", encryptSecret(key));
    return sendJson(res, 200, { ok:true, plan:checked.plan, customer:checked.customer, expiresAt:checked.expiresAt });
  }
  if (method === "GET" && path === "/api/v1/catalog") {
    return sendJson(res, 200, {
      product:PRODUCT,
      plans:publicPlanCatalog(),
      sources:SOURCE_CONNECTORS,
      sourceStatus:{ catalog:"Connector schema is registered but provider OAuth adapter is not shipped in this build." },
      destinations:DESTINATIONS
    });
  }

  const license = await currentLicense();
  if (!license.ok) return sendJson(res, 402, { error:"A valid VI RUSH license is required.", reason:license.reason });
  const plan = normalizePlan(license.plan);

  if(method==="GET"&&path==="/api/v1/workspaces"){
    const result=await pool.query("SELECT id,name,slug,created_at FROM workspaces WHERE status=$1 ORDER BY created_at",["active"]);
    return sendJson(res,200,{workspaces:result.rows,selectedWorkspaceId:workspaceId});
  }
  if(method==="POST"&&path==="/api/v1/workspaces"){
    requireFeature(license,"client_workspaces");
    await checkLimit(license,"workspaces",defaultWorkspaceId);
    const body=await readBody(req),id=randomUUID();
    const name=safeName(body.name,"New client workspace");
    const slug="client-"+id.slice(0,8);
    const result=await pool.query("INSERT INTO workspaces(id,name,slug) VALUES($1,$2,$3) RETURNING id,name,slug,created_at",[id,name,slug]);
    return sendJson(res,201,{workspace:result.rows[0]});
  }
  const removeWorkspace=path.match(/^\/api\/v1\/workspaces\/([0-9a-f-]+)$/i);
  if(method==="DELETE"&&removeWorkspace){
    requireFeature(license,"client_workspaces");
    if(removeWorkspace[1]===defaultWorkspaceId)return sendJson(res,400,{error:"The default workspace cannot be deleted."});
    const result=await pool.query("DELETE FROM workspaces WHERE id=$1 AND status=$2",[removeWorkspace[1],"active"]);
    return sendJson(res,result.rowCount?200:404,{ok:result.rowCount>0});
  }

  if (method === "GET" && path === "/api/v1/connectors") {
    const result = await pool.query("SELECT * FROM connectors WHERE workspace_id=$1 ORDER BY created_at DESC", [workspaceId]);
    return sendJson(res, 200, { connectors:result.rows.map(connectorDto) });
  }
  if (method === "POST" && path === "/api/v1/connectors") {
    const body = await readBody(req);
    const type = String(body.type || "");
    const spec = getSourceConnector(type);
    if (!spec) return sendJson(res, 400, { error:"Unknown source connector." });
    requireFeature(license, spec.features[0]);
    await checkLimit(license, "connectors", workspaceId);
    if (spec.status !== "adapter") return sendJson(res, 501, { error:"This connector is registered but its provider adapter is not included in this release.", connector:type });
    const config = body.config || {};
    const credentials = body.credentials || {};
    const rightsEvidence = String(body.rightsEvidence || "").trim().slice(0,2000);
    const rightsAttested = body.rightsAttestationConfirmed === true;
    if (rightsAttested && rightsEvidence.length < 4) {
      return sendJson(res,400,{error:"A source-level ownership/license evidence reference is required for automatic rights clearance."});
    }
    const storedConfig = {
      ...config,
      rights_attestation: rightsAttested
        ? { confirmed:true, evidence:rightsEvidence, confirmedAt:new Date().toISOString(), confirmedBy:"local-admin" }
        : { confirmed:false }
    };
    const sample = await testConnector(type, config, credentials);
    const id = randomUUID();
    const encrypted = Object.keys(credentials).length ? encryptSecret(JSON.stringify(credentials)) : null;
    const result = await pool.query(
      "INSERT INTO connectors(id,workspace_id,name,type,config,credentials_cipher,status) VALUES($1,$2,$3,$4,$5::jsonb,$6,'connected') RETURNING *",
      [id,workspaceId,safeName(body.name,spec.label),type,JSON.stringify(storedConfig),encrypted]
    );
    return sendJson(res, 201, { connector:connectorDto(result.rows[0]), test:{ ok:true, sampleCount:sample.length } });
  }
  const syncMatch = path.match(/^\/api\/v1\/connectors\/([0-9a-f-]+)\/sync$/i);
  if (method === "POST" && syncMatch) {
    const result = await pool.query("SELECT id FROM connectors WHERE id=$1 AND workspace_id=$2", [syncMatch[1],workspaceId]);
    if (!result.rowCount) return sendJson(res, 404, { error:"Connector not found." });
    const jobId = await createJob({ workspaceId, type:"sync_connector", stage:"discovery", output:{ connectorId:syncMatch[1] }, license });
    return sendJson(res, 202, { ok:true, jobId });
  }
  const deleteConnector = path.match(/^\/api\/v1\/connectors\/([0-9a-f-]+)$/i);
  if (method === "DELETE" && deleteConnector) {
    const result = await pool.query("DELETE FROM connectors WHERE id=$1 AND workspace_id=$2", [deleteConnector[1],workspaceId]);
    return sendJson(res, result.rowCount ? 200 : 404, { ok:result.rowCount > 0 });
  }

  if (method === "GET" && path === "/api/v1/brands") {
    const result = await pool.query("SELECT id,name,handle,settings,created_at FROM brands WHERE workspace_id=$1 ORDER BY created_at", [workspaceId]);
    return sendJson(res, 200, { brands:result.rows });
  }
  if (method === "POST" && path === "/api/v1/brands") {
    requireFeature(license, "brand_watermark");
    const brandCount = await countRows("brands", workspaceId);
    if (brandCount >= 1) requireFeature(license, "multi_brand");
    await checkLimit(license, "brands", workspaceId);
    const body = await readBody(req), id = randomUUID();
    const result = await pool.query(
      "INSERT INTO brands(id,workspace_id,name,handle,settings) VALUES($1,$2,$3,$4,$5::jsonb) RETURNING id,name,handle,settings,created_at",
      [id,workspaceId,safeName(body.name,"New brand"),String(body.handle || "").slice(0,100),JSON.stringify(body.settings || {})]
    );
    return sendJson(res, 201, { brand:result.rows[0] });
  }

  const watermarkMatch = path.match(/^\/api\/v1\/brands\/([0-9a-f-]+)\/watermark$/i);
  if (method === "POST" && watermarkMatch) {
    requireFeature(license, "brand_watermark");
    const brand = await pool.query("SELECT id,settings FROM brands WHERE id=$1 AND workspace_id=$2", [watermarkMatch[1],workspaceId]);
    if (!brand.rowCount) return sendJson(res, 404, { error:"Brand not found." });
    const mime = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
    const extensions = { "image/png":".png", "image/jpeg":".jpg", "image/webp":".webp" };
    const extension = extensions[mime];
    if (!extension) return sendJson(res, 415, { error:"Watermark must be PNG, JPEG or WebP." });
    const directory = join(DATA_DIR,"brands");
    await mkdir(directory,{recursive:true});
    const filePath = join(directory,watermarkMatch[1]+extension);
    let bytes = 0;
    const limiter = new Transform({ transform(chunk,encoding,callback){ bytes+=chunk.length; if(bytes>5*1024*1024) callback(Object.assign(new Error("Watermark maximum size is 5 MB."),{statusCode:413})); else callback(null,chunk); } });
    try {
      await streamPipeline(req,limiter,createWriteStream(filePath,{flags:"w",mode:0o600}));
      if(bytes<16) throw Object.assign(new Error("Watermark file is empty or invalid."),{statusCode:400});
      const settings = { ...(brand.rows[0].settings || {}), watermark_path:filePath, watermark_mime:mime };
      await pool.query("UPDATE brands SET settings=$1::jsonb WHERE id=$2 AND workspace_id=$3",[JSON.stringify(settings),watermarkMatch[1],workspaceId]);
      return sendJson(res,200,{ok:true,brandId:watermarkMatch[1],bytes});
    } catch(error) { await unlink(filePath).catch(()=>{}); throw error; }
  }

  if (method === "GET" && path === "/api/v1/destinations") {
    const result = await pool.query("SELECT * FROM destinations WHERE workspace_id=$1 ORDER BY created_at DESC", [workspaceId]);
    return sendJson(res, 200, { destinations:result.rows.map(destinationDto) });
  }
  if (method === "POST" && path === "/api/v1/destinations") {
    const body = await readBody(req), platform = String(body.platform || "").toLowerCase();
    const spec = destinationById(platform);
    if (!spec) return sendJson(res, 400, { error:"Unknown publishing destination." });
    requireFeature(license, spec.feature);
    await checkLimit(license, "destinations", workspaceId);
    if (spec.status !== "adapter") return sendJson(res, 501, { error:"This publishing adapter is registered but not implemented in this release." });
    const credentials = body.credentials || {};
    if (!Object.keys(credentials).length) return sendJson(res, 400, { error:"Destination credentials are required." });
    if (platform === "youtube" && !(credentials.client_id && credentials.client_secret && credentials.refresh_token)) return sendJson(res, 400, { error:"YouTube requires OAuth client ID, client secret and refresh token." });
    if (platform === "instagram" && !(credentials.user_id && credentials.access_token && credentials.api_version)) return sendJson(res, 400, { error:"Instagram requires professional account ID, access token and Graph API version." });
    if (platform === "tiktok" && !(credentials.access_token && credentials.verified_url_prefix)) return sendJson(res, 400, { error:"TikTok requires access token and TikTok-verified media URL prefix." });
    const id = randomUUID();
    const result = await pool.query(
      "INSERT INTO destinations(id,workspace_id,name,platform,config,credentials_cipher,status) VALUES($1,$2,$3,$4,$5::jsonb,$6,'connected') RETURNING *",
      [id,workspaceId,safeName(body.name,spec.label),platform,JSON.stringify(body.config || {}),encryptSecret(JSON.stringify(credentials))]
    );
    return sendJson(res, 201, { destination:destinationDto(result.rows[0]) });
  }
  const tiktokInfo = path.match(/^\/api\/v1\/destinations\/([0-9a-f-]+)\/creator-info$/i);
  if (method === "POST" && tiktokInfo) {
    const result = await pool.query("SELECT * FROM destinations WHERE id=$1 AND workspace_id=$2 AND platform='tiktok'", [tiktokInfo[1],workspaceId]);
    if (!result.rowCount) return sendJson(res, 404, { error:"TikTok destination not found." });
    return sendJson(res, 200, await queryTikTokCreator(JSON.parse(decryptSecret(result.rows[0].credentials_cipher))));
  }

  if (method === "GET" && path === "/api/v1/pipelines") {
    const result = await pool.query("SELECT * FROM pipelines WHERE workspace_id=$1 ORDER BY created_at DESC", [workspaceId]);
    return sendJson(res, 200, { pipelines:result.rows });
  }
  if (method === "POST" && path === "/api/v1/pipelines") {
    const body = await readBody(req), connectors = Array.isArray(body.connectorIds) ? body.connectorIds : [], destinations = Array.isArray(body.destinationIds) ? body.destinationIds : [];
    const scheduleCheck = validateScheduleInterval(body.settings?.schedule_interval_minutes ?? 0);
    if (!scheduleCheck.ok) return sendJson(res,400,scheduleCheck);
    requireFeature(license, "source_connectors");
    const checked = validateDestinationSelection(destinations, featureSet(plan));
    if (!connectors.length) return sendJson(res, 400, { error:"At least one source connector is required." });
    if (body.brandId) {
      const brandCheck = await pool.query("SELECT id FROM brands WHERE id=$1 AND workspace_id=$2", [body.brandId,workspaceId]);
      if (!brandCheck.rowCount) return sendJson(res,400,{error:"Brand does not belong to this workspace."});
    }
    const connCheck = await pool.query("SELECT id,config FROM connectors WHERE workspace_id=$1 AND id=ANY($2::uuid[])", [workspaceId,connectors]);
    if (connCheck.rowCount !== new Set(connectors).size) return sendJson(res, 400, { error:"One or more source connectors do not exist in this workspace." });
    if (destinations.length && checked.ok === false) return sendJson(res, 400, checked);
    let destinationRows = [];
    if (destinations.length) {
      const destCheck = await pool.query("SELECT id,platform FROM destinations WHERE workspace_id=$1 AND id=ANY($2::uuid[])", [workspaceId,destinations]);
      if (destCheck.rowCount !== new Set(destinations).size) return sendJson(res, 400, { error:"One or more destinations do not exist in this workspace." });
      destinationRows = destCheck.rows;
    }
    const automationCheck = validateAutomationSettings({
      connectors:connCheck.rows,
      destinations:destinationRows,
      settings:body.settings || {}
    });
    if (!automationCheck.ok) {
      const rightsError = automationCheck.errors.find(error=>error.code==="source_rights_attestation_required");
      if (rightsError) return sendJson(res,403,{
        error:"Automatic rendering requires an explicit ownership/license attestation and evidence reference on every source connector.",
        connectorsMissingRightsEvidence:rightsError.connectorIds
      });
      return sendJson(res,400,{error:"Automatic pipeline settings are incomplete or invalid.",details:automationCheck.errors});
    }
    if (automationCheck.normalized.auto_render) requireFeature(license,"video_render");
    const settings = {
      ...(body.settings || {}),
      ...automationCheck.normalized,
      schedule_interval_minutes:scheduleCheck.intervalMinutes
    };
    await checkLimit(license, "pipelines", workspaceId);
    const id = randomUUID();
    const result = await pool.query(
      "INSERT INTO pipelines(id,workspace_id,brand_id,name,connector_ids,destination_ids,settings,enabled) VALUES($1,$2,$3,$4,$5::uuid[],$6::uuid[],$7::jsonb,$8) RETURNING *",
      [id,workspaceId,body.brandId || null,safeName(body.name,"New pipeline"),connectors,destinations,JSON.stringify(settings),Boolean(body.enabled) && scheduleCheck.intervalMinutes > 0]
    );
    return sendJson(res, 201, { pipeline:result.rows[0] });
  }
  const pipelineRun = path.match(/^\/api\/v1\/pipelines\/([0-9a-f-]+)\/run$/i);
  if (method === "POST" && pipelineRun) {
    const result = await pool.query("SELECT * FROM pipelines WHERE id=$1 AND workspace_id=$2", [pipelineRun[1],workspaceId]);
    const pipeline = result.rows[0];
    if (!pipeline) return sendJson(res, 404, { error:"Pipeline not found." });
    const ids = [];
    for (const connectorId of pipeline.connector_ids) ids.push(await createJob({ workspaceId, pipelineId:pipeline.id, type:"sync_connector", stage:"discovery", output:{ connectorId }, license }));
    return sendJson(res, 202, { ok:true, jobs:ids });
  }

  if (method === "GET" && path === "/api/v1/items") {
    const result = await pool.query("SELECT * FROM content_items WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 250", [workspaceId]);
    return sendJson(res, 200, { items:result.rows.map(publicItem) });
  }
  if (method === "POST" && path === "/api/v1/items/upload") {
    requireFeature(license, "source_connectors");
    const mime = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
    const extensions = { "video/mp4":".mp4", "video/quicktime":".mov", "video/webm":".webm", "video/x-matroska":".mkv" };
    const extension = extensions[mime];
    if (!extension) return sendJson(res, 415, { error:"Upload MP4, MOV, WebM or MKV video files only." });
    await mkdir("/app/media/imports", { recursive:true });
    const id = randomUUID();
    const filePath = join("/app/media/imports", id + extension);
    const maxBytes = 500 * 1024 * 1024;
    let bytes = 0;
    const limiter = new Transform({
      transform(chunk, encoding, callback) {
        bytes += chunk.length;
        if (bytes > maxBytes) callback(Object.assign(new Error("Maximum upload size is 500 MB."), { statusCode:413 }));
        else callback(null, chunk);
      }
    });
    try {
      await streamPipeline(req, limiter, createWriteStream(filePath, { flags:"wx", mode:0o600 }));
      if (bytes < 100000) throw Object.assign(new Error("Uploaded video is empty or too small."), { statusCode:400 });
      const fileName = safeName(req.headers["x-file-name"], "uploaded-video" + extension);
      const title = safeName(req.headers["x-file-title"], fileName.replace(/\\.[^.]+$/,""));
      const creator = safeName(req.headers["x-file-creator"], "Customer upload");
      const result = await pool.query(
        "INSERT INTO content_items(id,workspace_id,external_id,provider,title,description,source_url,media_url,creator_name,rights_status,metadata) VALUES($1,$2,$3,'local_upload',$4,'','local://' || $3,$5,$6,'pending',$7::jsonb) RETURNING *",
        [id,workspaceId,id,title,filePath,creator,JSON.stringify({ importType:"local_upload", fileName, localFilePath:filePath, sizeBytes:bytes, mimeType:mime })]
      );
      await pool.query(
        "INSERT INTO media_assets(id,content_item_id,asset_type,storage_key,mime_type,size_bytes,metadata) VALUES($1,$2,'original_upload',$3,$4,$5,$6::jsonb)",
        [randomUUID(),id,filePath,mime,bytes,JSON.stringify({ local_file_path:filePath, fileName })]
      );
      return sendJson(res, 201, { item:publicItem(result.rows[0]), bytes, fileName });
    } catch (error) {
      await unlink(filePath).catch(() => {});
      throw error;
    }
  }

  if (method === "POST" && path === "/api/v1/items") {
    const body = await readBody(req), sourceUrl = String(body.sourceUrl || "").trim();
    if (!sourceUrl.startsWith("https://")) return sendJson(res, 400, { error:"A public HTTPS source URL is required. Import only content you own or are authorized to use." });
    const provider = "manual";
    const externalId = String(body.externalId || sourceUrl).slice(0,500);
    const id = randomUUID();
    const result = await pool.query(
      "INSERT INTO content_items(id,workspace_id,external_id,provider,title,description,source_url,media_url,creator_name,rights_status,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending',$10::jsonb) ON CONFLICT(workspace_id,provider,external_id) DO NOTHING RETURNING *",
      [id,workspaceId,externalId,provider,safeName(body.title,"Imported source"),String(body.description || "").slice(0,4000),sourceUrl,String(body.mediaUrl || ""),String(body.creatorName || "").slice(0,200),JSON.stringify({ importMode:"manual" })]
    );
    if (!result.rowCount) return sendJson(res, 409, { error:"This source is already in the content library." });
    return sendJson(res, 201, { item:publicItem(result.rows[0]) });
  }
  const rightsMatch = path.match(/^\/api\/v1\/items\/([0-9a-f-]+)\/rights$/i);
  if (method === "POST" && rightsMatch) {
    const body = await readBody(req), rights = validateRightsEvidence({ rightsStatus:body.rightsStatus, rightsEvidence:body.rightsEvidence });
    if (body.confirmOwnership !== true || !rights.ok) return sendJson(res, 400, { error:"Explicit ownership/permission confirmation and evidence reference are required.", reason:rights.reason || "confirmation_required" });
    const result = await pool.query(
      "UPDATE content_items SET rights_status='cleared',rights_evidence=$1,rights_confirmed_by='local-admin',rights_confirmed_at=NOW(),updated_at=NOW() WHERE id=$2 AND workspace_id=$3 RETURNING id,rights_status,rights_evidence,rights_confirmed_at",
      [String(body.rightsEvidence).slice(0,2000),rightsMatch[1],workspaceId]
    );
    return sendJson(res, result.rowCount ? 200 : 404, result.rowCount ? { item:result.rows[0] } : { error:"Item not found." });
  }
  const feedbackMatch = path.match(/^\/api\/v1\/items\/([0-9a-f-]+)\/feedback$/i);
  if (method === "POST" && feedbackMatch) {
    requireFeature(license,"learning_feedback");
    const body=await readBody(req);
    const item=await pool.query("SELECT id FROM content_items WHERE id=$1 AND workspace_id=$2",[feedbackMatch[1],workspaceId]);
    if(!item.rowCount)return sendJson(res,404,{error:"Content item not found."});
    const platform=String(body.platform||"").toLowerCase();
    if(!["youtube","instagram","tiktok","facebook","linkedin"].includes(platform))return sendJson(res,400,{error:"Unsupported feedback platform."});
    const views=Math.max(0,Math.floor(Number(body.views)||0));
    const likes=Math.max(0,Math.floor(Number(body.likes)||0));
    const comments=Math.max(0,Math.floor(Number(body.comments)||0));
    const shares=Math.max(0,Math.floor(Number(body.shares)||0));
    const watch=body.averageWatchSeconds==null?null:Math.max(0,Number(body.averageWatchSeconds)||0);
    const retention=body.retentionPercent==null?null:Math.min(100,Math.max(0,Number(body.retentionPercent)||0));
    const result=await pool.query(
      "INSERT INTO performance_feedback(id,workspace_id,content_item_id,platform,views,likes,comments,shares,average_watch_seconds,retention_percent,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *",
      [randomUUID(),workspaceId,feedbackMatch[1],platform,views,likes,comments,shares,watch,retention,String(body.notes||"").slice(0,1000)]
    );
    return sendJson(res,201,{feedback:result.rows[0]});
  }
  if(method==="GET"&&path==="/api/v1/feedback"){
    requireFeature(license,"learning_feedback");
    const result=await pool.query(
      "SELECT platform,COUNT(*)::int AS records,SUM(views)::bigint AS views,SUM(likes)::bigint AS likes,ROUND(AVG(retention_percent),2) AS average_retention FROM performance_feedback WHERE workspace_id=$1 GROUP BY platform ORDER BY views DESC",
      [workspaceId]
    );
    return sendJson(res,200,{performance:result.rows});
  }

  const renderMatch = path.match(/^\/api\/v1\/items\/([0-9a-f-]+)\/render$/i);
  if (method === "POST" && renderMatch) {
    requireFeature(license, "video_render");
    const renderOptions = await readBody(req);
    const result = await pool.query("SELECT * FROM content_items WHERE id=$1 AND workspace_id=$2", [renderMatch[1],workspaceId]);
    const item = result.rows[0];
    if (!item) return sendJson(res, 404, { error:"Item not found." });
    if (item.rights_status !== "cleared" || !item.rights_evidence) return sendJson(res, 403, { error:"Rendering requires confirmed ownership/permission and a rights evidence reference." });
    const jobId = await createJob({ workspaceId, itemId:item.id, type:"render_item", stage:"rendering", output:{ startSeconds:renderOptions.startSeconds, durationSeconds:renderOptions.durationSeconds, brandId:renderOptions.brandId }, license });
    return sendJson(res, 202, { ok:true, jobId });
  }
  const retryPublishMatch = path.match(/^\/api\/v1\/items\/([0-9a-f-]+)\/publications\/([0-9a-f-]+)\/retry$/i);
  if (method === "POST" && retryPublishMatch) {
    const body = await readBody(req);
    if (body.confirmNoExternalPost !== true || body.userConsent !== true) {
      return sendJson(res,400,{error:"Explicitly confirm that the destination account has no completed or in-progress copy before retrying."});
    }
    const itemResult = await pool.query("SELECT * FROM content_items WHERE id=$1 AND workspace_id=$2",[retryPublishMatch[1],workspaceId]);
    const item = itemResult.rows[0];
    if (!item || item.rights_status !== "cleared" || !item.rights_evidence) return sendJson(res,403,{error:"A rights-cleared content item is required."});
    const destinationResult = await pool.query("SELECT * FROM destinations WHERE id=$1 AND workspace_id=$2",[retryPublishMatch[2],workspaceId]);
    const destination = destinationResult.rows[0];
    if (!destination) return sendJson(res,404,{error:"Publishing destination not found."});
    const spec = destinationById(destination.platform);
    requireFeature(license,spec.feature);
    if (destination.platform === "tiktok" && body.tiktokOriginalContentConfirmed !== true) {
      return sendJson(res,400,{error:"TikTok retry requires separate confirmation of original content or explicit reuse permission."});
    }
    const asset = await pool.query("SELECT id FROM media_assets WHERE content_item_id=$1 AND asset_type='vertical_mp4' LIMIT 1",[item.id]);
    if (!asset.rowCount) return sendJson(res,400,{error:"Render the video before retrying publication."});
    const reset = await pool.query(
      "UPDATE publish_results SET status='retry_authorized',error=NULL WHERE content_item_id=$1 AND destination_id=$2 AND status IN ('unknown','failed','retry_authorized') RETURNING id",
      [item.id,destination.id]
    );
    if (!reset.rowCount) return sendJson(res,409,{error:"Only failed or uncertain publication attempts can be retried. Check the destination account before confirming."});
    const jobId = await createJob({
      workspaceId,itemId:item.id,type:"publish_item",stage:"publishing",
      output:{
        destinationId:destination.id,
        userConsent:true,
        title:String(body.title||item.title).slice(0,100),
        description:String(body.description||item.description).slice(0,4000),
        tags:Array.isArray(body.tags)?body.tags.slice(0,30):[],
        privacyLevel:String(body.privacyLevel||destination.config?.privacy_level||"SELF_ONLY"),
        isAigc:Boolean(body.isAigc),
        tiktokOriginalContentConfirmed:destination.platform==="tiktok" && body.tiktokOriginalContentConfirmed===true
      },
      license
    });
    return sendJson(res,202,{ok:true,jobId,retryAuthorized:true});
  }

  const publishMatch = path.match(/^\/api\/v1\/items\/([0-9a-f-]+)\/publish$/i);
  if (method === "POST" && publishMatch) {
    const body = await readBody(req);
    if (body.userConsent !== true) return sendJson(res, 400, { error:"Explicit consent to publish this item is required." });
    const ids = Array.isArray(body.destinationIds) ? body.destinationIds : [];
    if (!ids.length) return sendJson(res, 400, { error:"Select at least one destination." });
    const item = await pool.query("SELECT * FROM content_items WHERE id=$1 AND workspace_id=$2", [publishMatch[1],workspaceId]);
    if (!item.rowCount || item.rows[0].rights_status !== "cleared") return sendJson(res, 403, { error:"A cleared source with rights evidence is required." });
    const asset = await pool.query("SELECT id FROM media_assets WHERE content_item_id=$1 AND asset_type='vertical_mp4' LIMIT 1", [publishMatch[1]]);
    if (!asset.rowCount) return sendJson(res, 400, { error:"Render the video before publishing." });
    const destinations = await pool.query("SELECT id,platform FROM destinations WHERE workspace_id=$1 AND id=ANY($2::uuid[])", [workspaceId,ids]);
    if (destinations.rowCount !== new Set(ids).size) return sendJson(res, 400, { error:"One or more destinations do not exist in this workspace." });
    const priorPublications = await pool.query(
      "SELECT destination_id,platform,status,error FROM publish_results WHERE content_item_id=$1 AND destination_id=ANY($2::uuid[])",
      [publishMatch[1],ids]
    );
    if (priorPublications.rowCount) {
      return sendJson(res,409,{
        error:"A publication record already exists for one or more selected accounts. Check the account before using the explicit retry action.",
        publications:priorPublications.rows
      });
    }
    const includesTikTok = destinations.rows.some(destination => destination.platform === "tiktok");
    if (includesTikTok && body.tiktokOriginalContentConfirmed !== true) {
      return sendJson(res,400,{error:"TikTok requires a separate confirmation that this is your original content or content explicitly licensed for your TikTok account and compliant with TikTok's content-posting rules."});
    }
    const jobs = [];
    for (const dest of destinations.rows) {
      const spec = destinationById(dest.platform);
      requireFeature(license, spec.feature);
      const output = {
        destinationId:dest.id, userConsent:true, title:String(body.title || item.rows[0].title).slice(0,100),
        description:String(body.description || item.rows[0].description).slice(0,4000),
        tags:Array.isArray(body.tags) ? body.tags.slice(0,30) : [], privacyLevel:String(body.privacyLevel || "SELF_ONLY"),
        isAigc:Boolean(body.isAigc),
        tiktokOriginalContentConfirmed:dest.platform==="tiktok" && body.tiktokOriginalContentConfirmed===true
      };
      jobs.push(await createJob({ workspaceId, itemId:publishMatch[1], type:"publish_item", stage:"publishing", output, license }));
    }
    return sendJson(res, 202, { ok:true, jobs });
  }

  if(method==="GET"&&path==="/api/v1/publications"){
    const result=await pool.query(
      "SELECT pr.id,pr.content_item_id,ci.title,pr.destination_id,pr.platform,pr.status,pr.external_id,pr.public_url,pr.error,pr.created_at FROM publish_results pr JOIN content_items ci ON ci.id=pr.content_item_id WHERE ci.workspace_id=$1 ORDER BY pr.created_at DESC LIMIT 100",
      [workspaceId]
    );
    return sendJson(res,200,{publications:result.rows});
  }
  if (method === "GET" && path === "/api/v1/jobs") {
    const result = await pool.query("SELECT id,pipeline_id,content_item_id,type,status,stage,progress,error,output,started_at,completed_at,created_at FROM jobs WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 100", [workspaceId]);
    return sendJson(res, 200, { jobs:result.rows });
  }
  if (method === "GET" && path === "/api/v1/analytics") {
    const result = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM content_items WHERE workspace_id=$1) AS content_items,
        (SELECT COUNT(*)::int FROM content_items WHERE workspace_id=$1 AND rights_status='cleared') AS rights_cleared,
        (SELECT COUNT(*)::int FROM jobs WHERE workspace_id=$1 AND type='render_item' AND status='completed') AS rendered,
        (SELECT COUNT(*)::int FROM publish_results pr JOIN content_items ci ON ci.id=pr.content_item_id WHERE ci.workspace_id=$1 AND pr.status IN ('published','processing')) AS published,
        (SELECT COUNT(*)::int FROM jobs WHERE workspace_id=$1 AND status='failed') AS failed_jobs
    `, [workspaceId]);
    return sendJson(res, 200, { metrics:result.rows[0] });
  }
  return sendJson(res, 404, { error:"API route not found." });
}

async function scheduleDuePipelines() {
  const license=await currentLicense();
  if(!license.ok)return;
  const result=await pool.query("SELECT * FROM pipelines WHERE enabled=TRUE AND COALESCE((settings->>'schedule_interval_minutes')::int,0)>0 ORDER BY created_at");
  for(const pipeline of result.rows){
    const interval=validateScheduleInterval(pipeline.settings?.schedule_interval_minutes);
    if(!interval.ok||interval.intervalMinutes===0)continue;
    const reserved=await pool.query(
      "UPDATE pipelines SET last_scheduled_at=NOW(),updated_at=NOW() WHERE id=$1 AND enabled=TRUE AND (last_scheduled_at IS NULL OR last_scheduled_at <= NOW()-make_interval(mins=>$2)) RETURNING id",
      [pipeline.id,interval.intervalMinutes]
    );
    if(!reserved.rowCount)continue;
    try{
      for(const connectorId of pipeline.connector_ids){
        await createJob({workspaceId:pipeline.workspace_id,pipelineId:pipeline.id,type:"sync_connector",stage:"scheduled_discovery",output:{connectorId},license});
      }
    }catch(error){
      console.error(JSON.stringify({
        level:"error",
        event:"pipeline_schedule_run_skipped",
        pipelineId:pipeline.id,
        reason:String(error.code||"schedule_enqueue_failed"),
        error:String(error.message||error)
      }));
    }
  }
}

async function main() {
  if (!process.env.ADMIN_PASSWORD || !process.env.ENCRYPTION_KEY || !process.env.DATABASE_URL || !process.env.REDIS_URL) {
    throw new Error("ADMIN_PASSWORD, ENCRYPTION_KEY, DATABASE_URL and REDIS_URL must be configured.");
  }
  await initDb();
  const server = createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    if (req.headers["x-forwarded-proto"] === "https" || req.socket.encrypted) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    try { await route(req, res); }
    catch (error) {
      const status = Number(error.statusCode) || 500;
      console.error(JSON.stringify({ level:"error", route:req.url, status, error:String(error.message || error) }));
      if (!res.headersSent) sendJson(res, status, { error: status === 500 ? "Internal server error." : String(error.message || error), code:error.code || undefined, limit:error.limit || undefined });
      else res.destroy();
    }
  });
  const scheduler = setInterval(() => scheduleDuePipelines().catch(error => console.error(JSON.stringify({level:"error",event:"scheduler_error",error:String(error.message||error)}))), 30000);
  scheduler.unref();
  server.listen(PORT, "0.0.0.0", () => console.log("VI RUSH Content OS API listening on " + PORT));
  const shutdown = async () => { clearInterval(scheduler); server.close(); await queue.close(); await redis.quit(); await pool.end(); process.exit(0); };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main().catch(error => { console.error(error); process.exit(1); });
