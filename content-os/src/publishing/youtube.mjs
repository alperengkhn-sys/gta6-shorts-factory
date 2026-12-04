import { open, stat } from "node:fs/promises";

const CHUNK_BYTES = 8 * 1024 * 1024;
const MAX_TRANSIENT_RETRIES = 4;

async function retryDelay(attempt) {
  await new Promise(resolve => setTimeout(resolve, Math.min(8000, 500 * (2 ** attempt))));
}

function nextOffsetFromRange(range) {
  const match = String(range || "").match(/bytes=0-(\d+)/i);
  return match ? Number(match[1]) + 1 : 0;
}

async function queryUploadStatus(uploadUrl, size, fetchImpl) {
  const response = await fetchImpl(uploadUrl,{
    method:"PUT",
    headers:{"Content-Length":"0","Content-Range":`bytes */${size}`},
    body:Buffer.alloc(0),
    signal:AbortSignal.timeout(30000)
  });
  if(response.status===308) return {done:false,offset:nextOffsetFromRange(response.headers.get("range"))};
  if(response.status===200||response.status===201){
    const data=await response.json().catch(()=>({}));
    if(!data.id)throw new Error("YouTube resumable upload completed without a video ID.");
    return {done:true,data};
  }
  throw new Error("YouTube resumable upload status check failed with HTTP "+response.status+".");
}

export async function uploadResumableFile(uploadUrl,filePath,size,fetchImpl=fetch,options={}) {
  const parsed=new URL(uploadUrl);
  if(parsed.protocol!=="https:"||!(parsed.hostname==="googleapis.com"||parsed.hostname.endsWith(".googleapis.com"))) {
    throw new Error("Google returned an unexpected resumable upload URL.");
  }
  const chunkBytes=Math.max(256*1024,Math.floor(Number(options.chunkBytes)||CHUNK_BYTES));
  const file=await open(filePath,"r");
  try {
    let offset=0;
    while(offset<size){
      const length=Math.min(chunkBytes,size-offset);
      const buffer=Buffer.alloc(length);
      const read=await file.read(buffer,0,length,offset);
      if(read.bytesRead!==length)throw new Error("Video file changed during YouTube upload.");
      const end=offset+length-1;
      let attempt=0;
      let completed=false;
      while(!completed){
        let response;
        try {
          response=await fetchImpl(uploadUrl,{
            method:"PUT",
            headers:{
              "Content-Type":"video/mp4",
              "Content-Length":String(length),
              "Content-Range":`bytes ${offset}-${end}/${size}`
            },
            body:buffer,
            signal:AbortSignal.timeout(120000)
          });
        } catch(error) {
          if(attempt>=MAX_TRANSIENT_RETRIES)throw new Error("YouTube upload network retries exhausted: "+String(error.message||error));
          await retryDelay(attempt++);
          const status=await queryUploadStatus(uploadUrl,size,fetchImpl);
          if(status.done)return status.data;
          if(status.offset>offset){offset=status.offset;completed=true;}
          continue;
        }
        if(response.status===308){
          const serverOffset=nextOffsetFromRange(response.headers.get("range"));
          if(serverOffset>size)throw new Error("YouTube returned an invalid resumable upload offset.");
          if(serverOffset>offset){offset=serverOffset;completed=true;continue;}
          if(attempt>=MAX_TRANSIENT_RETRIES)throw new Error("YouTube resumable upload made no progress.");
          await retryDelay(attempt++);
          continue;
        }
        if(response.status===200||response.status===201){
          const data=await response.json().catch(()=>({}));
          if(!data.id)throw new Error("YouTube upload completed without a video ID.");
          return data;
        }
        if(response.status===429||response.status>=500){
          if(attempt>=MAX_TRANSIENT_RETRIES)throw new Error("YouTube upload failed after retries with HTTP "+response.status+".");
          await retryDelay(attempt++);
          const status=await queryUploadStatus(uploadUrl,size,fetchImpl);
          if(status.done)return status.data;
          if(status.offset>offset){offset=status.offset;completed=true;}
          continue;
        }
        const detail=await response.text().catch(()=>"");
        throw new Error("YouTube video upload failed with HTTP "+response.status+". "+detail.slice(0,500));
      }
    }
  } finally {
    await file.close();
  }
  throw new Error("YouTube upload ended without a completed video response.");
}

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
  const fileStats = await stat(filePath);
  const size = fileStats.size;
  if (!size) throw new Error("Rendered video is empty.");
  const meta = {
    snippet: {
      title: String(title).slice(0, 100),
      description: String(description).slice(0, 5000),
      tags: tags.slice(0, 30).map(tag=>String(tag).replace(/^#/,"").trim()).filter(Boolean),
      categoryId: "22"
    },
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
  if (!uploadUrl) throw new Error("Google did not return a resumable upload URL.");
  const data=await uploadResumableFile(uploadUrl,filePath,size,fetchImpl);
  return { platform: "youtube", externalId: data.id, url: "https://www.youtube.com/watch?v=" + data.id, status: "published" };
}
