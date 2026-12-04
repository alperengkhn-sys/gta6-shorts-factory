import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishYouTube } from "../src/publishing/youtube.mjs";

test("YouTube publisher uses resumable chunks and finishes after a 308 response", async () => {
  const directory=await mkdtemp(join(tmpdir(),"vrcos-youtube-"));
  const file=join(directory,"clip.mp4");
  const chunkSize=8*1024*1024;
  await writeFile(file,Buffer.alloc(chunkSize+17,7));
  const calls=[];
  const fetchImpl=async (url,options={})=>{
    calls.push({url:String(url),method:options.method||"GET",headers:options.headers||{}});
    if(String(url).includes("oauth2.googleapis.com/token")){
      return new Response(JSON.stringify({access_token:"access"}),{status:200});
    }
    if(options.method==="POST"&&String(url).includes("uploadType=resumable")){
      return new Response("",{status:200,headers:{location:"https://www.googleapis.com/upload/youtube/v3/videos?upload_id=unit-test"}});
    }
    if(options.method==="PUT"&&String(options.headers["Content-Range"]).startsWith("bytes 0-")){
      return new Response(null,{status:308,headers:{range:"bytes=0-"+(chunkSize-1)}});
    }
    if(options.method==="PUT"&&options.headers["Content-Range"]===`bytes ${chunkSize}-${chunkSize+16}/${chunkSize+17}`){
      return new Response(JSON.stringify({id:"video123"}),{status:201,headers:{"content-type":"application/json"}});
    }
    throw new Error("Unexpected YouTube API request: "+String(url));
  };
  try{
    const result=await publishYouTube({
      filePath:file,title:"A title",description:"A description",tags:["#gta6","shorts"],
      privacy:"private",credentials:{client_id:"id",client_secret:"secret",refresh_token:"refresh"},fetchImpl
    });
    assert.equal(result.externalId,"video123");
    assert.equal(result.status,"published");
    const uploadCalls=calls.filter(call=>call.method==="PUT");
    assert.equal(uploadCalls.length,2);
    assert.equal(uploadCalls[0].headers["Content-Range"],`bytes 0-${chunkSize-1}/${chunkSize+17}`);
    assert.equal(uploadCalls[1].headers["Content-Range"],`bytes ${chunkSize}-${chunkSize+16}/${chunkSize+17}`);
  }finally{
    await rm(directory,{recursive:true,force:true});
  }
});

test("YouTube publisher refuses a non-Google or non-HTTPS upload URL", async () => {
  const directory=await mkdtemp(join(tmpdir(),"vrcos-youtube-bad-url-"));
  const file=join(directory,"clip.mp4");
  await writeFile(file,Buffer.from("small"));
  const fetchImpl=async (url,options={})=>{
    if(String(url).includes("oauth2.googleapis.com/token"))return new Response(JSON.stringify({access_token:"access"}),{status:200});
    if(options.method==="POST")return new Response("",{status:200,headers:{location:"http://attacker.example/upload"}});
    throw new Error("Upload should not be attempted.");
  };
  try{
    await assert.rejects(()=>publishYouTube({
      filePath:file,title:"title",description:"description",
      credentials:{client_id:"id",client_secret:"secret",refresh_token:"refresh"},fetchImpl
    }),/unexpected resumable upload URL/i);
  }finally{
    await rm(directory,{recursive:true,force:true});
  }
});
