import { createReadStream, statSync } from "node:fs";

async function refreshGoogleToken(credentials, fetchImpl) {
  const body = new URLSearchParams({
    client_id: credentials.client_id,
    client_secret: credentials.client_secret,
    refresh_token: credentials.refresh_token,
    grant_type: "refresh_token"
  });
  const response = await fetchImpl("https://oauth2.googleapis.com/token", { method: "POST", body, signal: AbortSignal.timeout(20000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error("Google OAuth token refresh failed.");
  return data.access_token;
}

export async function publishYouTube({ filePath, title, description, tags = [], privacy = "private", credentials, fetchImpl = fetch }) {
  if (!["public", "private", "unlisted"].includes(privacy)) throw new Error("Invalid YouTube privacy status.");
  const token = await refreshGoogleToken(credentials, fetchImpl);
  const size = statSync(filePath).size;
  if (!size) throw new Error("Rendered video is empty.");
  const meta = {
    snippet: { title: String(title).slice(0, 100), description: String(description).slice(0, 5000), tags: tags.slice(0, 30), categoryId: "22" },
    status: { privacyStatus: privacy, selfDeclaredMadeForKids: false }
  };
  const init = await fetchImpl("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(size)
    },
    body: JSON.stringify(meta),
    signal: AbortSignal.timeout(30000)
  });
  if (!init.ok) throw new Error("YouTube upload initialization failed with HTTP " + init.status + ".");
  const uploadUrl = init.headers.get("location");
  if (!uploadUrl || !uploadUrl.startsWith("https://")) throw new Error("Google did not return a secure resumable upload URL.");
  const media = createReadStream(filePath);
  const upload = await fetchImpl(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "video/mp4", "Content-Length": String(size) },
    body: media,
    duplex: "half",
    signal: AbortSignal.timeout(15 * 60 * 1000)
  });
  const data = await upload.json().catch(() => ({}));
  if (!upload.ok || !data.id) throw new Error("YouTube video upload failed with HTTP " + upload.status + ".");
  return { platform: "youtube", externalId: data.id, url: "https://www.youtube.com/watch?v=" + data.id, status: "published" };
}
