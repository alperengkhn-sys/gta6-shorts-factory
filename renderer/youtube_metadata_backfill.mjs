#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildYouTubeMetadata } from "../src/youtube-seo.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MARKER_DIR = path.join(ROOT, ".github", "published-clips");
const REPORT_PATH = path.join(ROOT, "vi-rush-metadata-backfill.md");
const CHANNEL_HANDLE = "VIRUSHGTA6";
const API = "https://www.googleapis.com/youtube/v3";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REQUIRED_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/youtube.force-ssl",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
];
const APPLY = String(process.env.APPLY_CHANGES || "false").toLowerCase() === "true";
const MAX_UPDATES = Math.max(1, Math.min(100, Number(process.env.MAX_UPDATES || 100)));

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const raw = await response.text();
  let payload;
  try { payload = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("Google API returned invalid JSON (HTTP " + response.status + ")."); }
  if (!response.ok) {
    const reason = payload?.error?.errors?.[0]?.reason || payload?.error?.status || "";
    const message = payload?.error?.message || ("HTTP " + response.status);
    throw new Error((response.status + " " + reason + ": " + message).slice(0, 1200));
  }
  return payload;
}

async function refreshAccessToken() {
  const values = {
    client_id: process.env.YOUTUBE_CLIENT_ID || "",
    client_secret: process.env.YOUTUBE_CLIENT_SECRET || "",
    refresh_token: process.env.YOUTUBE_REFRESH_TOKEN || "",
    grant_type: "refresh_token",
  };
  const missing = Object.entries(values)
    .filter(([name, value]) => name !== "grant_type" && !String(value).trim())
    .map(([name]) => name);
  if (missing.length) throw new Error("Missing GitHub Actions secret(s): " + missing.join(", "));

  const payload = await requestJson(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(values),
  });
  const token = String(payload.access_token || "");
  if (!token) throw new Error("Google returned no access token.");

  let scopes = new Set(String(payload.scope || "").split(/\s+/).filter(Boolean));
  if (!scopes.size) {
    const info = await requestJson(
      "https://oauth2.googleapis.com/tokeninfo?" + new URLSearchParams({ access_token: token }),
    );
    scopes = new Set(String(info.scope || "").split(/\s+/).filter(Boolean));
  }
  const missingScopes = REQUIRED_SCOPES.filter((scope) => !scopes.has(scope));
  if (missingScopes.length) {
    throw new Error(
      "OAUTH_SCOPE_REQUIRED\n" +
      "No existing video was modified. The YOUTUBE_REFRESH_TOKEN grant must retain upload permission and add:\n" +
      missingScopes.map((scope) => "- " + scope).join("\n"),
    );
  }
  return token;
}

async function ytApi(token, endpoint, params = {}, options = {}) {
  const query = new URLSearchParams(params);
  const url = API + "/" + endpoint + (query.size ? "?" + query : "");
  const headers = {
    Authorization: "Bearer " + token,
    ...(options.body ? { "Content-Type": "application/json" } : {}),
  };
  return requestJson(url, {
    method: options.method || "GET",
    headers,
    body: options.body,
  });
}

function videoIdFromUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.hostname === "youtu.be" || url.hostname === "www.youtu.be") {
      return url.pathname.split("/").filter(Boolean)[0] || "";
    }
    if (url.hostname.endsWith("youtube.com")) {
      const watch = url.searchParams.get("v");
      if (watch) return watch;
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts.length >= 2 && ["shorts", "embed"].includes(parts[0])) return parts[1];
    }
  } catch {}
  return "";
}

async function readMarkers() {
  const files = (await fs.readdir(MARKER_DIR)).filter((name) => name.endsWith(".json")).sort();
  const map = new Map();
  for (const name of files) {
    try {
      const item = JSON.parse(await fs.readFile(path.join(MARKER_DIR, name), "utf8"));
      if (item.status !== "uploaded_public") continue;
      const videoId = videoIdFromUrl(item.video_url || item.youtube_url);
      if (!videoId || !item.source_url) continue;
      map.set(videoId, {
        videoId,
        sourceUrl: String(item.source_url),
        markerTitle: String(item.title || ""),
      });
    } catch {}
  }
  return { fileCount: files.length, markers: [...map.values()] };
}

async function fetchTargetChannel(token) {
  const payload = await ytApi(token, "channels", {
    part: "id,snippet,contentDetails",
    mine: "true",
    maxResults: "50",
  });
  const channels = payload.items || [];
  const target = channels.find((item) =>
    String(item.snippet?.customUrl || "").replace(/^@/, "").toLowerCase() === CHANNEL_HANDLE.toLowerCase()
  );
  if (!target) {
    const actual = channels.map((item) =>
      "@" + String(item.snippet?.customUrl || "").replace(/^@/, "") + " (" + item.id + ")"
    ).join(", ") || "none";
    throw new Error("TARGET_CHANNEL_MISMATCH: expected @" + CHANNEL_HANDLE + "; authorized account returned " + actual + ". No videos were modified.");
  }
  return {
    id: String(target.id),
    title: String(target.snippet?.title || ""),
    uploadsPlaylist: String(target.contentDetails?.relatedPlaylists?.uploads || ""),
  };
}

function fetchPublicShortsIds() {
  const result = spawnSync(
    "yt-dlp",
    [
      "--dump-single-json", "--skip-download", "--flat-playlist",
      "--playlist-end", "5000", "--no-warnings", "--quiet",
      "https://www.youtube.com/@" + CHANNEL_HANDLE + "/shorts",
    ],
    { encoding: "utf8", timeout: 90000, maxBuffer: 12 * 1024 * 1024 },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || "Public Shorts list could not be read.").slice(0, 1200));
  }
  const data = JSON.parse(result.stdout);
  const ids = new Set();
  for (const entry of data.entries || []) {
    const id = String(entry.id || videoIdFromUrl(entry.url || entry.webpage_url) || "");
    if (id) ids.add(id);
  }
  return ids;
}

async function fetchChannelVideoIds(token, playlistId) {
  const ids = new Set();
  let pageToken = "";
  let pages = 0;
  do {
    const params = { part: "contentDetails", playlistId, maxResults: "50" };
    if (pageToken) params.pageToken = pageToken;
    const payload = await ytApi(token, "playlistItems", params);
    for (const item of payload.items || []) {
      const id = String(item.contentDetails?.videoId || "");
      if (id) ids.add(id);
    }
    pageToken = String(payload.nextPageToken || "");
    pages += 1;
    if (pages > 200) throw new Error("Channel uploads playlist exceeds 10,000 entries.");
  } while (pageToken);
  return ids;
}

function fetchTwitchClipMetadata(url) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "yt-dlp",
      ["--dump-single-json", "--skip-download", "--no-warnings", "--quiet", "--socket-timeout", "8", "--retries", "0", "--extractor-retries", "0", url],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      finish(new Error("Twitch clip metadata request timed out."));
    }, 15000);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      if (stdout.length > 5 * 1024 * 1024) {
        child.kill("SIGTERM");
        finish(new Error("Twitch metadata response exceeded the size limit."));
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    child.on("error", (error) => finish(error));
    child.on("close", (status) => {
      if (status !== 0) {
        finish(new Error((stderr || stdout || "Twitch clip metadata could not be read.").slice(0, 700)));
        return;
      }
      try {
        const data = JSON.parse(stdout);
        finish(null, {
          title: String(data.title || ""),
          creator: String(data.uploader || data.channel || data.creator || ""),
        });
      } catch (error) {
        finish(new Error("Twitch metadata response could not be parsed: " + String(error.message || error)));
      }
    });
  });
}

async function prefetchTwitchMetadata(markers, concurrency = 6) {
  const results = new Map();
  let nextIndex = 0;
  let completed = 0;
  const workers = Array.from({ length: Math.min(concurrency, markers.length) }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= markers.length) return;
      const marker = markers[index];
      try {
        const metadata = await fetchTwitchClipMetadata(marker.sourceUrl);
        results.set(marker.videoId, { ok: true, metadata });
      } catch (error) {
        results.set(marker.videoId, { ok: false, error: String(error.message || error).slice(0, 500) });
      }
      completed += 1;
      if (completed % 10 === 0 || completed === markers.length) {
        console.log("TWITCH_METADATA_PROGRESS: " + completed + "/" + markers.length);
      }
    }
  });
  await Promise.all(workers);
  return results;
}

function markdownCell(value) {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function createReport({ channel, markers, results, apply }) {
  const updated = results.filter((item) => item.status === "updated").length;
  const candidates = results.filter((item) => item.status === "candidate").length;
  const skipped = results.filter((item) => item.status.startsWith("skipped")).length;
  const failed = results.filter((item) => item.status === "failed").length;
  const rows = results.map((item) => [
    item.videoId, item.status, item.reason || "", item.currentTitle || "",
    item.proposedTitle || "", item.sourceTitle || "",
  ]);
  const lines = [
    "# VI RUSH — Existing Shorts Metadata Backfill",
    "",
    "**Channel:** " + channel.title + " (@" + CHANNEL_HANDLE + ", " + channel.id + ")",
    "**Mode:** " + (apply ? "APPLY CHANGES" : "DRY RUN — no video metadata changed"),
    "**Marker files:** " + markers.fileCount,
    "**Unique public-upload markers checked:** " + markers.markers.length,
    "**Eligible metadata candidates:** " + candidates,
    "**Successfully updated:** " + updated,
    "**Skipped:** " + skipped,
    "**Failed:** " + failed,
    "",
    "Only public uploads belonging to the verified VI RUSH channel are considered. Metadata is derived from the original Twitch clip title and creator returned by Twitch. Vague, non-English, spoiler, or unsupported titles are skipped rather than filled with invented details.",
    "",
    "| Video ID | Result | Reason | Current title | Proposed title | Twitch source title |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows.map((row) => "| " + row.map(markdownCell).join(" | ") + " |"),
    "",
  ];
  return lines.join("\n");
}

async function main() {
  const markerSet = await readMarkers();
  let token = "";
  let channel;
  let channelIds;
  if (APPLY) {
    token = await refreshAccessToken();
    channel = await fetchTargetChannel(token);
    channelIds = await fetchChannelVideoIds(token, channel.uploadsPlaylist);
    console.log("Verified target channel @" + CHANNEL_HANDLE + " (" + channel.id + ").");
  } else {
    channelIds = fetchPublicShortsIds();
    channel = { id: "public-listing", title: "VI RUSH (public Shorts listing)" };
    console.log("Dry run: public @"+CHANNEL_HANDLE+" Shorts list contains "+channelIds.size+" entries; no OAuth access or video edits.");
  }
  const results = [];
  let plannedUpdates = 0;

  console.log("Unique factory markers: " + markerSet.markers.length + "; channel IDs: " + channelIds.size + ".");
  const sourceMetadataByVideo = await prefetchTwitchMetadata(markerSet.markers, 6);

  for (const marker of markerSet.markers) {
    const base = {
      videoId: marker.videoId,
      currentTitle: marker.markerTitle,
      proposedTitle: "",
      sourceTitle: "",
      reason: "",
      status: "",
    };
    try {
      if (!channelIds.has(marker.videoId)) {
        results.push({ ...base, status: "skipped_not_in_channel", reason: "Video ID is not in the verified channel uploads playlist." });
        continue;
      }

      const sourceResult = sourceMetadataByVideo.get(marker.videoId);
      if (!sourceResult?.ok) {
        results.push({ ...base, status: "skipped_source_unavailable", reason: sourceResult?.error || "Twitch source metadata was unavailable." });
        continue;
      }
      const source = sourceResult.metadata;
      base.sourceTitle = source.title;
      if (!source.title) {
        results.push({ ...base, status: "skipped_no_source_title", reason: "Twitch did not return the original clip title." });
        continue;
      }

      const metadata = buildYouTubeMetadata({
        originalTitle: source.title,
        creatorName: source.creator,
        sourceUrl: marker.sourceUrl,
      });
      if (!metadata.qualityPass) {
        results.push({ ...base, status: "skipped_quality", reason: metadata.qualityReason });
        continue;
      }
      base.proposedTitle = metadata.title;

      plannedUpdates += 1;
      if (!APPLY) {
        base.currentTitle = marker.markerTitle;
        results.push({ ...base, status: "candidate", reason: "Public video and Twitch source metadata passed quality checks; dry run only." });
        continue;
      }

      const current = await ytApi(token, "videos", { part: "snippet", id: marker.videoId });
      const video = current.items?.[0];
      if (!video) {
        results.push({ ...base, status: "skipped_video_unavailable", reason: "YouTube videos.list did not return this video." });
        continue;
      }

      base.currentTitle = String(video.snippet?.title || marker.markerTitle);
      const proposed = {
        title: metadata.title,
        description: metadata.description,
        tags: metadata.tags,
        categoryId: String(video.snippet?.categoryId || "20"),
        ...(video.snippet?.defaultLanguage ? { defaultLanguage: video.snippet.defaultLanguage } : {}),
        ...(video.snippet?.defaultAudioLanguage ? { defaultAudioLanguage: video.snippet.defaultAudioLanguage } : {}),
      };
      const existing = video.snippet || {};
      const same =
        String(existing.title || "") === proposed.title &&
        String(existing.description || "") === proposed.description &&
        JSON.stringify(existing.tags || []) === JSON.stringify(proposed.tags || []);
      if (same) {
        results.push({ ...base, status: "skipped_already_optimized", reason: "Current metadata already matches the new package." });
        continue;
      }

      if (plannedUpdates > MAX_UPDATES) {
        results.push({ ...base, status: "skipped_batch_limit", reason: "The per-run update limit is " + MAX_UPDATES + "." });
      } else {
        await ytApi(token, "videos", { part: "snippet" }, {
          method: "PUT",
          body: JSON.stringify({ id: marker.videoId, snippet: proposed }),
        });
        results.push({ ...base, status: "updated", reason: "YouTube accepted the metadata update." });
        console.log("UPDATED " + marker.videoId + ": " + metadata.title);
      }
    } catch (error) {
      const reason = String(error.message || error).slice(0, 900);
      const unavailable = /no longer available|not available|clip.*unavailable|http 404/i.test(reason);
      results.push({
        ...base,
        status: unavailable ? "skipped_source_unavailable" : "failed",
        reason,
      });
    }
  }

  const report = createReport({
    channel,
    markers: { fileCount: markerSet.fileCount, markers: markerSet.markers },
    results,
    apply: APPLY,
  });
  await fs.writeFile(REPORT_PATH, report + "\n", "utf8");
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) await fs.appendFile(summary, report + "\n", "utf8");
  console.log(report);
  if (results.some((item) => item.status === "failed")) process.exitCode = 1;
}

main().catch(async (error) => {
  const report = [
    "# VI RUSH — Existing Shorts Metadata Backfill: BLOCKED",
    "",
    "**No existing video metadata was changed.**",
    "",
    String(error.message || error),
    "",
  ].join("\n");
  await fs.writeFile(REPORT_PATH, report, "utf8").catch(() => {});
  if (process.env.GITHUB_STEP_SUMMARY) {
    await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, report + "\n", "utf8").catch(() => {});
  }
  console.error(report);
  process.exitCode = 1;
});
