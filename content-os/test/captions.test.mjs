import test from "node:test";
import assert from "node:assert/strict";
import { writeFile, unlink } from "node:fs/promises";
import { buildKaraokeAss, transcribeAudioFile } from "../src/media/captions.mjs";

test("caption builder creates bounded, word-timed ASS karaoke events", () => {
  const ass=buildKaraokeAss({
    duration:4,
    words:[
      {word:"This",start:0.1,end:0.35},
      {word:"is",start:0.36,end:0.5},
      {word:"a",start:0.51,end:0.6},
      {word:"caption",start:0.61,end:1.1},
      {word:"test.",start:1.11,end:1.55}
    ]
  },{durationSeconds:4});
  assert.match(ass,/PlayResX: 1080/);
  assert.ok(ass.includes("{\\k25}This"));
  assert.match(ass,/Dialogue: 0,/);
});

test("caption builder rejects empty timestamp responses", () => {
  assert.throws(()=>buildKaraokeAss({text:"No timestamps"}),/no timed words/);
});

test("transcription uses multipart upload and returns word timestamps", async () => {
  const path="/tmp/vrcos-transcription-test.mp3";
  await writeFile(path,Buffer.from("test audio bytes"));
  try{
    let request;
    const fakeFetch=async (url,options)=>{
      request={url:String(url),options};
      return new Response(JSON.stringify({text:"Hello world",words:[{word:"Hello",start:0,end:0.4},{word:"world",start:0.41,end:0.8}]}),{status:200,headers:{"content-type":"application/json"}});
    };
    const result=await transcribeAudioFile(path,{apiKey:"customer-test-key",fetchImpl:fakeFetch});
    assert.equal(result.words.length,2);
    assert.ok(request.url.endsWith("/audio/transcriptions"));
    assert.equal(request.options.headers.Authorization,"Bearer customer-test-key");
    assert.ok(request.options.body instanceof FormData);
  } finally { await unlink(path).catch(()=>{}); }
});
