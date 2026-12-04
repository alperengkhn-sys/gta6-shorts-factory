import { createWriteStream } from "node:fs";
import { Transform, Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { assertPublicHttpsUrl } from "../security.mjs";
import { buildCustomApiHeaders } from "../connectors/http-json.mjs";

const MAX_MEDIA_BYTES = 2 * 1024 * 1024 * 1024;

export async function downloadCustomMedia({ sourceConfig, credentials, mediaUrl, outputPath, fetchImpl = fetch }) {
  const target = await assertPublicHttpsUrl(mediaUrl);
  const apiOrigin = (() => { try { return new URL(sourceConfig.url).origin; } catch { return ""; } })();
  const headers = target.origin === apiOrigin
    ? await buildCustomApiHeaders(sourceConfig, credentials, fetchImpl)
    : { "User-Agent":"VI-RUSH-Content-OS/1.0" };
  headers.Accept = "video/*,application/octet-stream;q=0.9";

  const response = await fetchImpl(target, {
    method:"GET",
    headers,
    redirect:"manual",
    signal:AbortSignal.timeout(10 * 60 * 1000)
  });
  if (response.status >= 300 && response.status < 400) throw new Error("Custom media redirects are blocked; configure the final HTTPS or pre-signed media URL.");
  if (!response.ok || !response.body) throw new Error("Custom media endpoint returned HTTP " + response.status + ".");
  const type = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!(type.startsWith("video/") || type === "application/octet-stream" || type === "binary/octet-stream")) {
    throw new Error("Custom media endpoint did not return a video or binary stream.");
  }
  const length = Number(response.headers.get("content-length") || 0);
  if (length > MAX_MEDIA_BYTES) throw new Error("Custom media exceeds the 2 GB download limit.");
  let bytes = 0;
  const limiter = new Transform({
    transform(chunk, encoding, callback) {
      bytes += chunk.length;
      if (bytes > MAX_MEDIA_BYTES) callback(Object.assign(new Error("Custom media exceeds the 2 GB download limit."), { statusCode:413 }));
      else callback(null, chunk);
    }
  });
  await pipeline(Readable.fromWeb(response.body), limiter, createWriteStream(outputPath,{flags:"wx",mode:0o600}));
  if (bytes < 100000) throw new Error("Custom media download is unexpectedly small.");
  return { path:outputPath, sizeBytes:bytes, mimeType:type };
}
