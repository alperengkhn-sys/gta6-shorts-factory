import test from "node:test";
import assert from "node:assert/strict";
import { normalizeVideoReview, reviewVideoFrames, buildFrameTimestamps } from "../src/ai/video-reviewer.mjs";

test("visual review normalizes a valid suggested segment inside source bounds",()=>{
  assert.deepEqual(normalizeVideoReview({
    startSeconds:120.345,durationSeconds:45.6,score:92,
    reason:"Clear visible sequence with a strong reaction.",hook:"That turn was unexpected.",
    needsHumanReview:false
  },600),{
    startSeconds:120.34,durationSeconds:45.6,score:92,
    reason:"Clear visible sequence with a strong reaction.",hook:"That turn was unexpected.",
    needsHumanReview:false,analysisMode:"sampled_frame_vision"
  });
});

test("visual review clamps segment duration and source bounds",()=>{
  const result=normalizeVideoReview({startSeconds:590,durationSeconds:60,score:120},600);
  assert.equal(result.startSeconds,590);
  assert.equal(result.durationSeconds,10);
  assert.equal(result.score,100);
});

test("visual review rejects missing numeric fields and invalid frame counts",async()=>{
  assert.throws(()=>normalizeVideoReview({startSeconds:0,durationSeconds:30},60),/omitted/);
  await assert.rejects(()=>reviewVideoFrames([],{
    apiKey:"test",baseUrl:"https://example.com/v1",model:"vision",durationSeconds:60,
    fetchImpl:async()=>{throw new Error("must not fetch");}
  }),/between 3 and 16/);
});

test("vision review sends sampled frame images and validates the response",async()=>{
  let request;
  const frames=[
    {timestampSeconds:0,base64:"aGVsbG8="},
    {timestampSeconds:10,base64:"d29ybGQ="},
    {timestampSeconds:20,base64:"dGVzdA=="}
  ];
  const result=await reviewVideoFrames(frames,{
    apiKey:"test-key",baseUrl:"https://ai.example/v1",model:"vision-model",durationSeconds:40,
    fetchImpl:async(url,options)=>{
      request={url,body:JSON.parse(options.body)};
      return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({
        startSeconds:4,durationSeconds:25,score:84,reason:"Visible action and reaction.",hook:"Watch this change.",needsHumanReview:false
      })}}]}),{status:200,headers:{"content-type":"application/json"}});
    }
  });
  assert.equal(request.url,"https://ai.example/v1/chat/completions");
  const message=request.body.messages[1].content;
  assert.equal(message.filter(item=>item.type==="image_url").length,3);
  assert.equal(result.analysisMode,"sampled_frame_vision");
  assert.equal(result.score,84);
});

test("frame timestamps are spread across long videos without over-sampling",()=>{
  const timestamps=buildFrameTimestamps(3600,12);
  assert.equal(timestamps.length,12);
  assert.equal(timestamps[0],0);
  assert.equal(timestamps.at(-1),3599.75);
  assert.ok(timestamps.every((value,index)=>index===0||value>timestamps[index-1]));
});

test("frame timestamp count is bounded",()=>{
  assert.equal(buildFrameTimestamps(120,100).length,16);
  assert.equal(buildFrameTimestamps(120,1).length,3);
  assert.throws(()=>buildFrameTimestamps(0,12),/positive/);
});
