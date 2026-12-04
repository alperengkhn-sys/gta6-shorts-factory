import test from "node:test";
import assert from "node:assert/strict";
import { readFile, unlink } from "node:fs/promises";
import { downloadCustomMedia } from "../src/media/custom-downloader.mjs";

test("same-origin custom media uses customer API credentials", async () => {
  const path="/tmp/vrcos-custom-media-test.bin";
  let observedAuthorization="";
  const fakeFetch=async (url,options={})=>{
    observedAuthorization=options.headers?.Authorization||"";
    assert.equal(options.redirect,"manual");
    return new Response(new Uint8Array(150000).fill(7),{
      status:200,
      headers:{"content-type":"video/mp4","content-length":"150000"}
    });
  };
  try{
    const result=await downloadCustomMedia({
      sourceConfig:{url:"https://example.com/api/items",auth_type:"bearer"},
      credentials:{access_token:"customer-api-token"},
      mediaUrl:"https://example.com/media/video.mp4",
      outputPath:path,
      fetchImpl:fakeFetch
    });
    assert.equal(observedAuthorization,"Bearer customer-api-token");
    assert.equal(result.sizeBytes,150000);
    assert.equal((await readFile(path)).length,150000);
  }finally{await unlink(path).catch(()=>{});}
});

test("custom media does not forward API credentials to a different host", async () => {
  const path="/tmp/vrcos-custom-media-cross-origin-test.bin";
  let observedAuthorization="";
  const fakeFetch=async (url,options={})=>{
    observedAuthorization=options.headers?.Authorization||"";
    return new Response(new Uint8Array(150000).fill(8),{status:200,headers:{"content-type":"application/octet-stream"}});
  };
  try{
    await downloadCustomMedia({
      sourceConfig:{url:"https://example.com/api/items",auth_type:"bearer"},
      credentials:{access_token:"must-not-leak"},
      mediaUrl:"https://www.iana.org/assignments/media-types/application/octet-stream",
      outputPath:path,
      fetchImpl:fakeFetch
    });
    assert.equal(observedAuthorization,"");
  }finally{await unlink(path).catch(()=>{});}
});

test("custom media redirects and non-video responses are rejected", async () => {
  await assert.rejects(()=>downloadCustomMedia({
    sourceConfig:{url:"https://example.com/api/items"},
    credentials:{},
    mediaUrl:"https://example.com/video.mp4",
    outputPath:"/tmp/vrcos-custom-media-redirect.bin",
    fetchImpl:async()=>new Response("",{status:302,headers:{location:"https://example.com/other.mp4"}})
  }),/redirects are blocked/i);
  await assert.rejects(()=>downloadCustomMedia({
    sourceConfig:{url:"https://example.com/api/items"},
    credentials:{},
    mediaUrl:"https://example.com/video.mp4",
    outputPath:"/tmp/vrcos-custom-media-html.bin",
    fetchImpl:async()=>new Response("not a video",{status:200,headers:{"content-type":"text/html"}})
  }),/did not return a video/i);
});
