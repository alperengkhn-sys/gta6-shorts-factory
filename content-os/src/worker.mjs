import { Worker, Queue } from "bullmq";
import Redis from "ioredis";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readdir, stat, writeFile, readFile } from "node:fs/promises";
import { join, basename } from "node:path";
import { createReadStream } from "node:fs";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { pool, initDb, getSetting } from "./db.mjs";
import { decryptSecret, assertPublicHttpsUrl } from "./security.mjs";
import { LicenseClient } from "./licensing/client.mjs";
import { PLANS, normalizePlan, hasFeature } from "./plans.mjs";
import { destinationById } from "./publishing/catalog.mjs";
import { buildInstallationFingerprint } from "./licensing/identity.mjs";
import { discoverWithConnector } from "./connectors/runner.mjs";
import { scoreContent, buildPlatformVariant } from "./pipeline/engine.mjs";
import { reviewMetadata } from "./ai/reviewer.mjs";
import { reviewVideoFrames, buildFrameTimestamps } from "./ai/video-reviewer.mjs";
import { publishToPlatform } from "./publishing/index.mjs";
import { fetchTikTokPostStatus } from "./publishing/tiktok.mjs";
import { parseSilenceIntervals, chooseActiveSegment } from "./media/segment-selector.mjs";
import { transcribeAudioFile, buildKaraokeAss } from "./media/captions.mjs";
import { validateRenderedProbe } from "./media/quality.mjs";
import { publicationReservationDecision } from "./publishing/idempotency.mjs";
import { downloadCustomMedia } from "./media/custom-downloader.mjs";

const execFileAsync = promisify(execFile);
const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: null });
const queueName = "vi-rush-content-os";
const licenseClient = new LicenseClient({ baseUrl:process.env.LICENSE_SERVER_URL, intervalMs:60_000 });

async function assertActiveInstallationLicense() {
  const encryptedKey = await getSetting("license_key_cipher");
  const licenseKey = encryptedKey ? decryptSecret(encryptedKey) : String(process.env.LICENSE_KEY || "").trim();
  if (!licenseKey) throw new Error("Background processing requires an activated VI RUSH license.");
  const dataDir = process.env.DATA_DIR || "/app/data";
  const persistentId = (await readFile(join(dataDir,"installation-id"),"utf8")).trim();
  let hostMachineId = "";
  try { hostMachineId = (await readFile("/host-machine-id","utf8")).trim(); }
  catch { hostMachineId = (await readFile("/etc/machine-id","utf8")).trim(); }
  if (!/^[0-9a-f-]{36}$/i.test(persistentId) || !/^[0-9a-f-]{16,128}$/i.test(hostMachineId)) {
    throw new Error("Installation identity is unavailable; background processing is disabled.");
  }
  const installationId = buildInstallationFingerprint(persistentId,hostMachineId);
  const result = await licenseClient.verify(licenseKey,installationId);
  if (!result.ok || !normalizePlan(result.plan)) {
    throw new Error("Background processing is blocked because the installation license is inactive (" + String(result.reason || "invalid_license") + ").");
  }
  return result;
}
const analysisQueue = new Queue(queueName, { connection: redis });

async function createWorkerJob({ workspaceId, pipelineId = null, itemId = null, type, stage, output = {}, licensePlan }) {
  const planKey = normalizePlan(licensePlan);
  if (!planKey || !PLANS[planKey]) throw new Error("A valid plan is required for automatic pipeline work.");
  const quota = PLANS[planKey].limits.monthlyJobs;
  const usage = await pool.query(
    "SELECT COUNT(*)::int AS n FROM jobs WHERE workspace_id=$1 AND created_at >= date_trunc('month',NOW()) AND type <> 'poll_tiktok_status'",
    [workspaceId]
  );
  if (Number(usage.rows[0]?.n || 0) >= quota) return { queued:false, reason:"monthly_job_limit_reached" };
  const id = randomUUID();
  await pool.query(
    "INSERT INTO jobs(id,workspace_id,pipeline_id,content_item_id,type,status,stage,output) VALUES($1,$2,$3,$4,$5,'queued',$6,$7::jsonb)",
    [id,workspaceId,pipelineId,itemId,type,stage,JSON.stringify(output)]
  );
  await analysisQueue.add(type,{jobId:id,workspaceId,pipelineId,itemId,output,...output,licensePlan:planKey},{
    jobId:id,
    attempts:type==="publish_item"?1:3,
    backoff:{type:"exponential",delay:5000},
    removeOnComplete:500,
    removeOnFail:1000
  });
  return { queued:true, jobId:id };
}
const s3 = new S3Client({
  region: process.env.S3_REGION || "auto",
  endpoint: process.env.S3_ENDPOINT || undefined,
  credentials: process.env.S3_ACCESS_KEY_ID ? {
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || ""
  } : undefined,
  forcePathStyle: Boolean(process.env.S3_ENDPOINT)
});

function parseCipher(cipher) {
  if (!cipher) return {};
  return JSON.parse(decryptSecret(cipher));
}

async function updateJob(id, patch) {
  const sets = [];
  const values = [];
  let index = 1;
  for (const [key, value] of Object.entries(patch)) {
    sets.push(key + "=$" + index + (key === "output" ? "::jsonb" : ""));
    index += 1;
    values.push(value);
  }
  values.push(id);
  await pool.query("UPDATE jobs SET " + sets.join(",") + ",updated_at=NOW() WHERE id=$" + index, values);
}

async function discoverConnector(job) {
  const result = await pool.query("SELECT * FROM connectors WHERE id=$1 AND workspace_id=$2", [job.connectorId, job.workspaceId]);
  const connector = result.rows[0];
  if (!connector) throw new Error("Source connector no longer exists.");
  const credentials = parseCipher(connector.credentials_cipher);
  const items = await discoverWithConnector({
    id: connector.id, type: connector.type, config: connector.config
  }, credentials);
  let inserted = 0;
  const attestation = connector.config?.rights_attestation || {};
  const rightsEvidence = String(attestation.evidence || "").trim();
  const sourceRightsCleared = attestation.confirmed === true && rightsEvidence.length >= 4;
  for (const item of items) {
    if (!item.sourceUrl && !item.mediaUrl) continue;
    const externalId = String(item.externalId || item.sourceUrl || item.mediaUrl).slice(0, 500);
    const provider = String(item.provider || connector.type).slice(0, 40);
    const itemId = randomUUID();
    const rightsStatus = sourceRightsCleared ? "cleared" : "pending";
    const result = await pool.query(`
      INSERT INTO content_items(
        id,workspace_id,connector_id,external_id,provider,title,description,source_url,media_url,creator_name,
        published_at,duration_seconds,rights_status,rights_evidence,rights_confirmed_by,rights_confirmed_at,metadata
      )
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb)
      ON CONFLICT(workspace_id,provider,external_id) DO NOTHING
      RETURNING id
    `, [
      itemId, connector.workspace_id, connector.id, externalId, provider,
      item.title || "Untitled source", item.description || "", item.sourceUrl || item.mediaUrl || "",
      item.mediaUrl || "", item.creatorName || "", item.publishedAt || null,
      item.durationSeconds || null, rightsStatus,
      sourceRightsCleared ? rightsEvidence : null,
      sourceRightsCleared ? "source_owner_attestation" : null,
      sourceRightsCleared ? new Date() : null,
      JSON.stringify({ ...(item.metadata || {}), sourceRightsAttested:sourceRightsCleared, rightsEvidenceRef:sourceRightsCleared?rightsEvidence:null })
    ]);
    if (result.rowCount) {
      inserted += 1;
      const queued = await createWorkerJob({
        workspaceId:connector.workspace_id,
        pipelineId:job.pipelineId || null,
        itemId,
        type:"analyze_item",
        stage:"analyzing",
        licensePlan:job.licensePlan
      });
      if (!queued.queued) {
        await pool.query("UPDATE content_items SET status='discovered',updated_at=NOW() WHERE id=$1",[itemId]);
      }
    }
  }
  await pool.query("UPDATE connectors SET status='connected',last_sync_at=NOW(),last_error=NULL WHERE id=$1", [connector.id]);
  return { scanned: items.length, inserted };
}

async function analyzeItem(job) {
  const result = await pool.query("SELECT * FROM content_items WHERE id=$1 AND workspace_id=$2", [job.itemId, job.workspaceId]);
  const item = result.rows[0];
  if (!item) throw new Error("Content item not found.");
  const score = scoreContent({
    title: item.title, description: item.description,
    durationSeconds: Number(item.duration_seconds || 0),
    hasSpeech: Boolean(item.metadata?.hasSpeech),
    hasClearEvent: Boolean(item.metadata?.hasClearEvent),
    isDuplicate: false
  });
  let aiReview = null;
  if (process.env.AI_API_KEY && process.env.AI_BASE_URL && process.env.AI_MODEL) {
    aiReview = await reviewMetadata(item, { apiKey:process.env.AI_API_KEY, baseUrl:process.env.AI_BASE_URL, model:process.env.AI_MODEL });
  }
  const combinedScore = aiReview ? Math.round(score * 0.45 + aiReview.score * 0.55) : score;
  const nextMetadata = { ...(item.metadata || {}), aiReview };
  await pool.query("UPDATE content_items SET score=$1,metadata=$2::jsonb,updated_at=NOW() WHERE id=$3", [combinedScore, JSON.stringify(nextMetadata), item.id]);

  let automaticRender = { queued:false, reason:"manual_pipeline_or_auto_render_disabled" };
  if (job.pipelineId) {
    const pipelineResult = await pool.query(
      "SELECT id,brand_id,settings,enabled FROM pipelines WHERE id=$1 AND workspace_id=$2",
      [job.pipelineId,job.workspaceId]
    );
    const pipeline = pipelineResult.rows[0];
    const settings = pipeline?.settings || {};
    const threshold = Math.max(0,Math.min(100,Number(settings.minimum_score ?? 65) || 0));
    const humanReviewRequired = Boolean(aiReview?.needsHumanReview);
    if (settings.auto_render === true) {
      if (item.rights_status !== "cleared" || !item.rights_evidence) {
        automaticRender = { queued:false, reason:"source_rights_not_cleared" };
      } else if (combinedScore < threshold) {
        automaticRender = { queued:false, reason:"below_minimum_quality_score", score:combinedScore, threshold };
      } else if (humanReviewRequired) {
        automaticRender = { queued:false, reason:"ai_reviewer_requested_human_review" };
      } else {
        automaticRender = await createWorkerJob({
          workspaceId:job.workspaceId,
          pipelineId:job.pipelineId,
          itemId:item.id,
          type:"render_item",
          stage:"rendering",
          output:{
            brandId:pipeline.brand_id || null,
            maxDurationSeconds:Math.max(20,Math.min(90,Number(settings.max_duration_seconds)||60))
          },
          licensePlan:job.licensePlan
        });
      }
    }
  }
  return {
    score:combinedScore,
    aiReviewAvailable:Boolean(aiReview),
    rightsStatus:item.rights_status,
    automaticRender,
    note:"AI review evaluates metadata only. Automatic rendering requires an explicit source ownership/license attestation and the pipeline's quality threshold."
  };
}

async function sampleVideoFrames(sourcePath,sourceDuration,workdir) {
  const requestedCount=Math.max(4,Math.min(12,Math.floor(Number(process.env.AI_VIDEO_FRAME_COUNT)||12)));
  const timestamps=buildFrameTimestamps(sourceDuration,requestedCount);
  const frameDirectory=join(workdir,"vision-frames");
  await mkdir(frameDirectory,{recursive:true});
  const frames=[];
  for(let offset=0;offset<timestamps.length;offset+=3){
    const group=timestamps.slice(offset,offset+3);
    const results=await Promise.all(group.map(async(timestamp,index)=>{
      const framePath=join(frameDirectory,"frame-"+String(offset+index).padStart(2,"0")+".jpg");
      await execFileAsync("ffmpeg",[
        "-y","-hide_banner","-loglevel","error",
        "-ss",String(timestamp),"-i",sourcePath,
        "-frames:v","1","-vf","scale=512:-2","-q:v","6",framePath
      ],{timeout:90000,maxBuffer:2*1024*1024});
      const bytes=await readFile(framePath);
      return {timestampSeconds:timestamp,base64:bytes.toString("base64")};
    }));
    frames.push(...results);
  }
  if(frames.length<3)throw new Error("AI visual review could not extract at least three sample frames.");
  return frames;
}

async function renderItem(job) {
  const result = await pool.query("SELECT * FROM content_items WHERE id=$1 AND workspace_id=$2", [job.itemId, job.workspaceId]);
  const item = result.rows[0];
  if (!item) throw new Error("Content item not found.");
  if (item.rights_status !== "cleared" || !item.rights_evidence) throw new Error("Rendering blocked: rights evidence has not been recorded.");
  if (!process.env.S3_BUCKET || !process.env.S3_PUBLIC_BASE_URL || !process.env.S3_ACCESS_KEY_ID || !process.env.S3_SECRET_ACCESS_KEY) {
    throw new Error("S3-compatible media storage is not configured.");
  }
  const workdir = join("/app/tmp", job.id);
  await mkdir(workdir, { recursive: true });
  await updateJob(job.id, { status: "active", stage: "downloading", progress: 10, started_at: new Date() });
  let sourcePath = "";
  if (item.metadata?.importType === "local_upload") {
    const uploadPath = String(item.metadata.localFilePath || "");
    if (!uploadPath.startsWith("/app/media/imports/")) throw new Error("Local upload path failed validation.");
    await stat(uploadPath);
    sourcePath = uploadPath;
  } else if (item.provider === "http_json" && item.media_url && item.connector_id) {
    const connectorResult = await pool.query("SELECT config,credentials_cipher FROM connectors WHERE id=$1 AND workspace_id=$2", [item.connector_id,item.workspace_id]);
    const connector = connectorResult.rows[0];
    if (!connector) throw new Error("The custom API source connector is no longer available.");
    const downloaded = await downloadCustomMedia({
      sourceConfig:connector.config,
      credentials:parseCipher(connector.credentials_cipher),
      mediaUrl:item.media_url,
      outputPath:join(workdir,"custom-source.media")
    });
    sourcePath = downloaded.path;
  } else {
    const sourceUrl = await assertPublicHttpsUrl(item.media_url || item.source_url);
    const outputTemplate = join(workdir, "source.%(ext)s");
    await execFileAsync("yt-dlp", ["--no-playlist", "--no-progress", "--restrict-filenames", "--socket-timeout", "20", "--no-cache-dir", "-f", "bv*+ba/b", "--merge-output-format", "mp4", "-o", outputTemplate, sourceUrl.toString()], { timeout: 12 * 60 * 1000, maxBuffer: 10 * 1024 * 1024 });
    const files = (await readdir(workdir)).filter(name => name.startsWith("source.") && !name.endsWith(".part") && !name.endsWith(".json") && /\\.(mp4|mkv|mov|webm|m4v)$/i.test(name));
    if (!files.length) throw new Error("Source downloader did not create a media file.");
    sourcePath = join(workdir, files[0]);
  }
  const sourceStats = await stat(sourcePath);
  if (sourceStats.size < 100000) throw new Error("Downloaded source is unexpectedly small.");
  const probe = await execFileAsync("ffprobe", ["-v","error","-show_entries","format=duration","-of","default=noprint_wrappers=1:nokey=1",sourcePath], { timeout:30000, maxBuffer:1024*1024 });
  const sourceDuration = Number(String(probe.stdout || "").trim());
  if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) throw new Error("Could not determine source video duration.");
  let segment = null;
  let videoReview = null;
  if (process.env.AI_VIDEO_MODEL && process.env.AI_API_KEY && process.env.AI_BASE_URL) {
    await updateJob(job.id,{stage:"visual_review",progress:24});
    const frames=await sampleVideoFrames(sourcePath,sourceDuration,workdir);
    videoReview=await reviewVideoFrames(frames,{
      apiKey:process.env.AI_API_KEY,
      baseUrl:process.env.AI_BASE_URL,
      model:process.env.AI_VIDEO_MODEL,
      durationSeconds:sourceDuration
    });
  }
  if (Number.isFinite(Number(job.startSeconds)) && Number.isFinite(Number(job.durationSeconds)) && Number(job.durationSeconds) > 0) {
    segment = { startSeconds:Math.max(0,Math.min(sourceDuration-1,Number(job.startSeconds))), durationSeconds:Math.max(1,Math.min(90,Number(job.durationSeconds),sourceDuration-Number(job.startSeconds))), method:"manual_trim" };
  } else {
    let silenceLog = "";
    try {
      const scan = await execFileAsync("ffmpeg", ["-hide_banner","-i",sourcePath,"-vn","-af","silencedetect=noise=-36dB:d=0.6","-f","null","-"], { timeout:12*60*1000, maxBuffer:8*1024*1024 });
      silenceLog = String(scan.stderr || "");
    } catch (scanError) {
      silenceLog = String(scanError.stderr || "");
    }
    const maxDuration = Math.max(20,Math.min(90,Number(job.maxDurationSeconds)||60));
    segment = chooseActiveSegment(sourceDuration,parseSilenceIntervals(silenceLog),{
      targetDuration:Math.min(55,maxDuration),minDuration:Math.min(20,maxDuration),maxDuration
    });
    if(videoReview){
      const pipelineSettings=job.pipelineId
        ? (await pool.query("SELECT settings FROM pipelines WHERE id=$1 AND workspace_id=$2",[job.pipelineId,job.workspaceId])).rows[0]?.settings || {}
        : {};
      const minimumScore=Math.max(0,Math.min(100,Number(pipelineSettings.minimum_score??55)||0));
      if(job.pipelineId && pipelineSettings.auto_render===true && (videoReview.needsHumanReview || videoReview.score<minimumScore)){
        const reason={
          score:videoReview.score,
          minimumScore,
          humanReviewRequired:videoReview.needsHumanReview
        };
        await pool.query(
          "UPDATE content_items SET status='review_required',metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{videoReview}', $1::jsonb, true),updated_at=NOW() WHERE id=$2 AND workspace_id=$3",
          [JSON.stringify({ ...videoReview,automaticRenderBlocked:true,reason }),item.id,item.workspace_id]
        );
        return { skipped:true,reason:"visual_quality_gate",videoReview };
      }
      const start=Math.max(0,Math.min(Math.max(0,sourceDuration-1),videoReview.startSeconds));
      const duration=Math.max(1,Math.min(maxDuration,videoReview.durationSeconds,sourceDuration-start));
      segment={startSeconds:Number(start.toFixed(2)),durationSeconds:Number(duration.toFixed(2)),activityRatio:segment.activityRatio,method:"ai_visual_review",visualScore:videoReview.score};
    }
  }
  let captionStatus = "disabled";
  let captionsPath = "";
  if (String(process.env.CAPTIONS_ENABLED || "false").toLowerCase() === "true") {
    await updateJob(job.id, { stage:"transcribing", progress:25 });
    const audioPath = join(workdir,"caption-audio.mp3");
    await execFileAsync("ffmpeg", ["-y","-ss",String(segment.startSeconds),"-i",sourcePath,"-t",String(segment.durationSeconds),"-vn","-ac","1","-ar","16000","-b:a","64k",audioPath], { timeout:120000, maxBuffer:2*1024*1024 });
    const transcript = await transcribeAudioFile(audioPath,{
      apiKey:process.env.TRANSCRIPTION_API_KEY,
      baseUrl:process.env.TRANSCRIPTION_BASE_URL || "https://api.openai.com/v1",
      model:process.env.TRANSCRIPTION_MODEL || "whisper-1"
    });
    const ass = buildKaraokeAss(transcript,{durationSeconds:segment.durationSeconds});
    captionsPath = join(workdir,"captions.ass");
    await writeFile(captionsPath,ass,{encoding:"utf8",mode:0o600});
    captionStatus = Array.isArray(transcript.words) && transcript.words.length ? "word_timed" : "segment_timed";
  }
  const renderedPath = join(workdir, "vertical.mp4");
  let watermarkPath = "";
  if (job.brandId) {
    const brand = await pool.query("SELECT settings FROM brands WHERE id=$1 AND workspace_id=$2", [job.brandId,item.workspace_id]);
    const candidate = String(brand.rows[0]?.settings?.watermark_path || "");
    if (candidate) {
      if (!candidate.startsWith("/app/data/brands/")) throw new Error("Brand watermark path is outside the protected brand asset directory.");
      await stat(candidate);
      watermarkPath = candidate;
    }
  }
  await updateJob(job.id, { stage: "rendering", progress: captionsPath ? 45 : 35 });
  const subtitleFilter = captionsPath ? ",subtitles='" + captionsPath.replace(/\\/g,"/").replace(/:/g,"\\:") + "'" : "";
  const ffmpegArgs = ["-y","-ss",String(segment.startSeconds),"-i",sourcePath];
  if (watermarkPath) {
    const watermarkGraph = "[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1[base];[1:v]scale=220:-1,format=rgba,colorchannelmixer=aa=0.88[mark];[base][mark]overlay=W-w-32:H-h-32[watermarked]" +
      (captionsPath ? ";[watermarked]subtitles='" + captionsPath.replace(/\\/g,"/").replace(/:/g,"\\:") + "'[vout]" : ";[watermarked]null[vout]");
    ffmpegArgs.push("-i",watermarkPath,"-t",String(segment.durationSeconds),"-filter_complex",watermarkGraph,
      "-map","[vout]","-map","0:a?");
  } else {
    ffmpegArgs.push("-t",String(segment.durationSeconds),"-vf",
      "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1" + subtitleFilter,
      "-map","0:v:0","-map","0:a?");
  }
  ffmpegArgs.push("-c:v","libx264","-preset","medium","-crf","21","-pix_fmt","yuv420p","-r","30",
    "-c:a","aac","-b:a","192k","-ar","48000","-movflags","+faststart","-max_muxing_queue_size","2048",renderedPath);
  await execFileAsync("ffmpeg", ffmpegArgs, { timeout: 15 * 60 * 1000, maxBuffer: 20 * 1024 * 1024 });
  const rendered = await stat(renderedPath);
  if (rendered.size < 100000) throw new Error("Rendered MP4 failed output validation.");
  const outputProbe = await execFileAsync("ffprobe", [
    "-v","error","-show_entries","format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate,sample_rate",
    "-of","json",renderedPath
  ], { timeout:30000, maxBuffer:2*1024*1024 });
  const renderQuality = validateRenderedProbe(JSON.parse(String(outputProbe.stdout || "{}")));
  await updateJob(job.id, { stage: "uploading_asset", progress: 75 });
  const key = "renders/" + item.workspace_id + "/" + item.id + "/" + job.id + ".mp4";
  await s3.send(new PutObjectCommand({
    Bucket: process.env.S3_BUCKET, Key: key, Body: createReadStream(renderedPath),
    ContentLength: rendered.size, ContentType: "video/mp4",
    CacheControl: "public, max-age=31536000, immutable"
  }));
  const publicUrl = process.env.S3_PUBLIC_BASE_URL.replace(/\/$/, "") + "/" + key;
  await pool.query(
    "INSERT INTO media_assets(id,content_item_id,asset_type,storage_key,public_url,mime_type,size_bytes,metadata) VALUES($1,$2,'vertical_mp4',$3,$4,'video/mp4',$5,$6::jsonb)",
    [randomUUID(), item.id, key, publicUrl, rendered.size, JSON.stringify({ ...renderQuality,rightsEvidence:item.rights_evidence,local_file_path:renderedPath,segment,videoReview,brandId:job.brandId||null,watermarkApplied:Boolean(watermarkPath),captionStatus })]
  );
  await pool.query("UPDATE content_items SET status='ready',updated_at=NOW() WHERE id=$1", [item.id]);

  const automaticPublications = [];
  if (job.pipelineId && job.licensePlan && item.rights_status === "cleared" && item.rights_evidence) {
    const pipelineResult = await pool.query(
      "SELECT destination_ids,settings FROM pipelines WHERE id=$1 AND workspace_id=$2",
      [job.pipelineId,job.workspaceId]
    );
    const pipeline = pipelineResult.rows[0];
    const settings = pipeline?.settings || {};
    if (settings.auto_publish === true && settings.auto_publish_confirmed === true && Array.isArray(pipeline.destination_ids)) {
      const destinations = await pool.query(
        "SELECT id,platform,config FROM destinations WHERE workspace_id=$1 AND id=ANY($2::uuid[])",
        [job.workspaceId,pipeline.destination_ids]
      );
      const planKey = normalizePlan(job.licensePlan);
      for (const destination of destinations.rows) {
        const spec = destinationById(destination.platform);
        if (!spec || !hasFeature(planKey,spec.feature)) {
          automaticPublications.push({ destinationId:destination.id,queued:false,reason:"plan_feature_not_available" });
          continue;
        }
        if (destination.platform === "tiktok" && settings.tiktok_original_content_confirmed !== true) {
          automaticPublications.push({ destinationId:destination.id,queued:false,reason:"tiktok_original_content_confirmation_missing" });
          continue;
        }
        const queued = await createWorkerJob({
          workspaceId:job.workspaceId,
          pipelineId:job.pipelineId,
          itemId:item.id,
          type:"publish_item",
          stage:"publishing",
          output:{
            destinationId:destination.id,
            userConsent:true,
            title:String(item.metadata?.aiReview?.title || item.title).slice(0,100),
            description:String(item.metadata?.aiReview?.description || item.description).slice(0,4000),
            tags:Array.isArray(item.metadata?.aiReview?.tags)?item.metadata.aiReview.tags.slice(0,30):[],
            privacyLevel:String(destination.config?.privacy_level || "SELF_ONLY"),
            isAigc:Boolean(settings.is_aigc),
            tiktokOriginalContentConfirmed:destination.platform==="tiktok" && settings.tiktok_original_content_confirmed===true
          },
          licensePlan:job.licensePlan
        });
        automaticPublications.push({ destinationId:destination.id,...queued });
      }
    }
  }
  return {
    publicUrl,
    sizeBytes: rendered.size,
    output: renderedPath,
    segment,
    captionStatus,
    watermarkApplied:Boolean(watermarkPath),
    automaticPublications
  };
}

async function reservePublication(job, item, destination) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const inserted = await client.query(
      "INSERT INTO publish_results(id,content_item_id,destination_id,platform,status,last_job_id) VALUES($1,$2,$3,$4,'submitting',$5) ON CONFLICT(content_item_id,destination_id) DO NOTHING RETURNING id",
      [randomUUID(),item.id,destination.id,destination.platform,job.jobId]
    );
    if (inserted.rowCount) {
      await client.query("COMMIT");
      return { reserved:true };
    }
    const previous = await client.query(
      "SELECT id,status,last_job_id,external_id,public_url,error FROM publish_results WHERE content_item_id=$1 AND destination_id=$2 FOR UPDATE",
      [item.id,destination.id]
    );
    const existing = previous.rows[0];
    if (!existing) throw new Error("Publication reservation could not be read after conflict.");
    const decision = publicationReservationDecision(existing,job.jobId);
    if (!decision.reserve) {
      await client.query("COMMIT");
      return { reserved:false, reason:decision.reason, existing };
    }
    const retried = await client.query(
      "UPDATE publish_results SET status='submitting',last_job_id=$1,error=NULL,external_id=NULL,public_url=NULL,created_at=NOW() WHERE id=$2 AND status IN ('failed','rejected','retry_authorized') RETURNING id",
      [job.jobId,existing.id]
    );
    await client.query("COMMIT");
    return retried.rowCount ? { reserved:true } : { reserved:false,reason:"publication_state_changed",existing };
  } catch(error) {
    await client.query("ROLLBACK").catch(()=>{});
    throw error;
  } finally {
    client.release();
  }
}

async function markPublicationUnknown(job, item, destination, error) {
  await pool.query(
    "UPDATE publish_results SET status='unknown',error=$1,created_at=NOW() WHERE content_item_id=$2 AND destination_id=$3 AND last_job_id=$4 AND status='submitting'",
    ["Publication outcome is uncertain. Check the destination account before retrying. "+String(error.message||error).slice(0,1200),item.id,destination.id,job.jobId]
  );
}

async function publishItem(job) {
  const itemResult = await pool.query("SELECT * FROM content_items WHERE id=$1 AND workspace_id=$2", [job.itemId, job.workspaceId]);
  const item = itemResult.rows[0];
  if (!item || item.rights_status !== "cleared" || !item.rights_evidence) throw new Error("Publication blocked: cleared rights evidence is required.");
  const assetResult = await pool.query("SELECT * FROM media_assets WHERE content_item_id=$1 AND asset_type='vertical_mp4' ORDER BY created_at DESC LIMIT 1", [item.id]);
  const asset = assetResult.rows[0];
  if (!asset?.public_url) throw new Error("A public rendered MP4 is required before publication.");
  const destinationResult = await pool.query("SELECT * FROM destinations WHERE id=$1 AND workspace_id=$2", [job.destinationId, job.workspaceId]);
  const destination = destinationResult.rows[0];
  if (!destination) throw new Error("Publishing destination not found.");
  const credentials = parseCipher(destination.credentials_cipher);
  const ai = item.metadata?.aiReview || {};
  const baseTitle = job.output?.title || ai.title || item.title;
  const baseDescription = job.output?.description || ai.description || item.description;
  const variant = buildPlatformVariant({ title:baseTitle, description:baseDescription }, destination.platform);
  const tags = Array.isArray(job.output?.tags) && job.output.tags.length ? job.output.tags : (ai.tags || []);
  const payload = {
    filePath: asset.metadata?.local_file_path || "",
    videoUrl: asset.public_url,
    title: variant.title,
    description: variant.description,
    caption: variant.title + "\n\n" + variant.description + (tags.length ? "\n\n" + tags.map(x => "#" + String(x).replace(/^#/,"").replace(/\\s+/g,"")).join(" ") : ""),
    tags,
    privacy: destination.config?.privacy || "private",
    privacyLevel: destination.config?.privacy_level || "SELF_ONLY",
    isAigc: Boolean(job.output?.isAigc),
    userConsent: job.output?.userConsent === true,
    tiktokOriginalContentConfirmed: job.output?.tiktokOriginalContentConfirmed === true,
    credentials
  };
  const reservation = await reservePublication(job,item,destination);
  if (!reservation.reserved) {
    return {
      platform:destination.platform,
      status:reservation.existing?.status || "unknown",
      externalId:reservation.existing?.external_id || "",
      url:reservation.existing?.public_url || "",
      skipped:true,
      reason:reservation.reason
    };
  }
  let result;
  try {
    result = await publishToPlatform(destination.platform, payload, process.env);
  } catch(error) {
    await markPublicationUnknown(job,item,destination,error);
    throw new Error("Publication outcome is uncertain; the platform may have accepted the post. Check the destination account before using the explicit retry action. "+String(error.message||error));
  }
  try {
    const saved = await pool.query(
      "UPDATE publish_results SET status=$1,external_id=$2,public_url=$3,error=NULL,created_at=NOW() WHERE content_item_id=$4 AND destination_id=$5 AND last_job_id=$6",
      [result.status,result.externalId||null,result.url||null,item.id,destination.id,job.jobId]
    );
    if (!saved.rowCount) throw new Error("The publication result could not be committed to the local ledger.");
  } catch(error) {
    await markPublicationUnknown(job,item,destination,error);
    throw new Error("The platform response was received but the local publication ledger could not be updated. Check the destination account before retrying. "+String(error.message||error));
  }
  if (destination.platform === "tiktok" && result.status === "processing" && result.externalId) {
    try {
      await scheduleTikTokStatusCheck(item.workspace_id,item.id,destination.id,result.externalId,0);
    } catch(error) {
      await pool.query(
        "UPDATE publish_results SET error=$1 WHERE content_item_id=$2 AND destination_id=$3 AND last_job_id=$4",
        ["TikTok accepted the post but status polling could not be queued: "+String(error.message||error).slice(0,800),item.id,destination.id,job.jobId]
      );
      console.error(JSON.stringify({level:"error",event:"tiktok_status_poll_schedule_failed",itemId:item.id,destinationId:destination.id,error:String(error.message||error)}));
    }
  }
  return result;
}

async function scheduleTikTokStatusCheck(workspaceId,itemId,destinationId,publishId,attempt) {
  const jobId=randomUUID();
  const payload={workspaceId,itemId,destinationId,publishId,attempt};
  await pool.query(
    "INSERT INTO jobs(id,workspace_id,content_item_id,type,status,stage,output) VALUES($1,$2,$3,'poll_tiktok_status','queued','status_check',$4::jsonb)",
    [jobId,workspaceId,itemId,JSON.stringify(payload)]
  );
  await analysisQueue.add("poll_tiktok_status",{jobId,...payload},{jobId,delay:60000,attempts:2,backoff:{type:"exponential",delay:10000},removeOnComplete:500,removeOnFail:1000});
}

async function pollTikTokStatus(job) {
  const destinationResult=await pool.query("SELECT * FROM destinations WHERE id=$1 AND workspace_id=$2 AND platform='tiktok'",[job.destinationId,job.workspaceId]);
  const destination=destinationResult.rows[0];
  if(!destination)throw new Error("TikTok destination is no longer available.");
  const credentials=parseCipher(destination.credentials_cipher);
  const status=await fetchTikTokPostStatus(credentials,job.publishId);
  const finalStatus=status.status==="PUBLISH_COMPLETE"?"published":status.status==="FAILED"?"failed":"processing";
  const postId=status.postIds[0]||null;
  await pool.query(
    "UPDATE publish_results SET status=$1,external_id=COALESCE($2,external_id),public_url=NULL,error=$3,created_at=NOW() WHERE content_item_id=$4 AND destination_id=$5",
    [finalStatus,postId,finalStatus==="failed"?(status.failReason||"TikTok rejected the post."):null,job.itemId,job.destinationId]
  );
  if(finalStatus==="processing"&&Number(job.attempt||0)<9){
    await scheduleTikTokStatusCheck(job.workspaceId,job.itemId,job.destinationId,job.publishId,Number(job.attempt||0)+1);
  }
  return {publishId:job.publishId,status:status.status,finalStatus,failReason:status.failReason,attempt:Number(job.attempt||0)+1,willRetry:finalStatus==="processing"&&Number(job.attempt||0)<9};
}

await initDb();
const worker = new Worker(queueName, async task => {
  let job = task.data;
  try {
    const activeLicense = await assertActiveInstallationLicense();
    job = { ...job, licensePlan:activeLicense.plan };
    await updateJob(job.jobId, { status: "active", stage: task.name, progress: 5, started_at: new Date() });
    let output;
    if (task.name === "sync_connector") output = await discoverConnector(job);
    else if (task.name === "analyze_item") output = await analyzeItem(job);
    else if (task.name === "render_item") output = await renderItem(job);
    else if (task.name === "publish_item") output = await publishItem(job);
    else if (task.name === "poll_tiktok_status") output = await pollTikTokStatus(job);
    else throw new Error("Unknown Content OS job type: " + task.name);
    await updateJob(job.jobId, { status: "completed", stage: "completed", progress: 100, output: JSON.stringify(output), completed_at: new Date(), error: null });
    return output;
  } catch (error) {
    await updateJob(job.jobId, { status: "failed", stage: "failed", error: String(error.message || error).slice(0, 2000), completed_at: new Date() });
    throw error;
  }
}, { connection: redis, concurrency: Number(process.env.WORKER_CONCURRENCY || 2), lockDuration: 20 * 60 * 1000 });

worker.on("completed", task => console.log(JSON.stringify({ level:"info", event:"job_completed", jobId:task.id })));
worker.on("failed", (task, error) => console.error(JSON.stringify({ level:"error", event:"job_failed", jobId:task?.id, error:String(error.message || error) })));
console.log("VI RUSH Content OS worker listening on queue " + queueName);
